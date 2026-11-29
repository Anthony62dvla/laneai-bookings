-- Lane AI Bookings: deposits by bank transfer or payment link, with no Stripe account needed.
-- Run this once in Supabase after 003_deposits.sql: SQL Editor > New query > paste > Run. Safe to run again.
--
-- The stylist saves her bank details (or a PayPal/Monzo/SumUp link) in her dashboard. A client booking a service with a
-- deposit gets those details and a payment reference, and the time is held (24 hours by default). The stylist taps
-- "Deposit received" when the money arrives. If it never does, the hold runs out and the slot is free again.

alter table stylists add column if not exists deposit_method text not null default 'stripe';
alter table stylists drop constraint if exists stylists_deposit_method;
alter table stylists add constraint stylists_deposit_method check (deposit_method in ('stripe','manual'));
alter table stylists add column if not exists manual_ready boolean not null default false;
alter table stylists add column if not exists manual_hold_hours int not null default 24;
alter table stylists drop constraint if exists stylists_manual_hold_hours;
alter table stylists add constraint stylists_manual_hold_hours check (manual_hold_hours between 2 and 72);

alter table bookings add column if not exists deposit_method text;   -- 'stripe' | 'manual' when a deposit was asked for

-- Bank details are private: only the stylist (and admins) can read them; clients see them only on their own held booking.
create table if not exists stylist_payment_details (
  stylist_id uuid primary key references stylists(id) on delete cascade,
  account_name text not null default '',
  sort_code text not null default '',
  account_number text not null default '',
  pay_link text not null default '',
  updated_at timestamptz not null default now()
);
alter table stylist_payment_details enable row level security;
drop policy if exists "owner reads payment details" on stylist_payment_details;
create policy "owner reads payment details" on stylist_payment_details for select using (owns_stylist(stylist_id));
grant select on stylist_payment_details to authenticated;

-- The stylist's dashboard saves the deposit method and details through this (it also sets the public on/off flags).
create or replace function save_deposit_settings(p_stylist uuid, p_method text, p_account_name text, p_sort_code text,
  p_account_number text, p_pay_link text, p_hold_hours int)
returns boolean language plpgsql security definer set search_path = public as $$
declare sc text := regexp_replace(coalesce(p_sort_code, ''), '\D', '', 'g');
        an text := regexp_replace(coalesce(p_account_number, ''), '\D', '', 'g');
        link text := trim(coalesce(p_pay_link, ''));
        nm text := trim(coalesce(p_account_name, ''));
        ok boolean;
begin
  if not owns_stylist(p_stylist) then raise exception 'Not allowed'; end if;
  if p_method not in ('stripe','manual') then raise exception 'Unknown deposit method'; end if;
  if sc <> '' and length(sc) <> 6 then raise exception 'A sort code has 6 numbers, like 12-34-56.'; end if;
  if an <> '' and length(an) <> 8 then raise exception 'An account number has 8 numbers.'; end if;
  if link <> '' and link !~* '^https://[^\s]+\.[^\s]+$' then raise exception 'The payment link should start with https://'; end if;
  ok := (nm <> '' and length(sc) = 6 and length(an) = 8) or link <> '';
  if p_method = 'manual' and not ok then raise exception 'Add your bank details (name, sort code and account number) or a payment link.'; end if;
  insert into stylist_payment_details (stylist_id, account_name, sort_code, account_number, pay_link, updated_at)
  values (p_stylist, nm, sc, an, link, now())
  on conflict (stylist_id) do update set account_name = excluded.account_name, sort_code = excluded.sort_code,
    account_number = excluded.account_number, pay_link = excluded.pay_link, updated_at = now();
  update stylists set deposit_method = p_method, manual_ready = ok, manual_hold_hours = greatest(2, least(72, coalesce(p_hold_hours, 24)))
   where id = p_stylist;
  return ok;
end $$;

-- Stylists may not switch deposits on/off or change the method except through save_deposit_settings.
create or replace function guard_plan() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') and not is_admin() and (new.plan is distinct from old.plan or new.plan_until is distinct from old.plan_until
      or new.active is distinct from old.active or new.slug is distinct from old.slug
      or new.owner_email is distinct from old.owner_email or new.owner is distinct from old.owner
      or new.stripe_account_id is distinct from old.stripe_account_id or new.stripe_ready is distinct from old.stripe_ready
      or new.manual_ready is distinct from old.manual_ready or new.deposit_method is distinct from old.deposit_method) then
    raise exception 'Only an admin can change plan, status, link, owner or payments account';
  end if;
  return new;
end $$;

-- Short reference the client puts on the bank transfer, e.g. "EMVE 3F9A2C".
create or replace function deposit_reference(p_business text, p_token uuid) returns text
language sql immutable as $$
  select trim(upper(left(regexp_replace(coalesce(p_business, ''), '[^A-Za-z]', '', 'g'), 4)) || ' ' || upper(left(replace(p_token::text, '-', ''), 6)));
$$;

-- The stylist taps "Deposit received" (bank transfer / payment link only; card deposits are confirmed by Stripe).
create or replace function mark_deposit_received(p_booking uuid)
returns text language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  select * into b from bookings where id = p_booking;
  if not found or not owns_stylist(b.stylist_id) then raise exception 'Booking not found.'; end if;
  if b.deposit_method is distinct from 'manual' then raise exception 'Card deposits are confirmed automatically by Stripe.'; end if;
  if b.deposit_paid then return b.status; end if;
  if b.status not in ('pending','expired') then raise exception 'This booking is %.', b.status; end if;
  if b.status = 'expired' or b.hold_until <= now() then
    if exists (select 1 from bookings o where o.stylist_id = b.stylist_id and o.day = b.day and o.id <> b.id and booking_holds_time(o)
                 and o.start_min < b.end_min and o.end_min > b.start_min) then
      raise exception 'That time has been booked by someone else since. Please refund the client.';
    end if;
  end if;
  update bookings set status = 'booked', deposit_paid = true, deposit_paid_at = now(), hold_until = null, seen = true where id = b.id;
  return 'booked';
end $$;

-- The stylist notes that she has sent a bank-transfer deposit back.
create or replace function mark_deposit_refunded(p_booking uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  select * into b from bookings where id = p_booking;
  if not found or not owns_stylist(b.stylist_id) then raise exception 'Booking not found.'; end if;
  if b.deposit_method is distinct from 'manual' or not b.deposit_paid then return false; end if;
  update bookings set deposit_refunded = true where id = b.id;
  return true;
end $$;

create or replace function create_booking(p_slug text, p_service uuid, p_day date, p_start int,
  p_name text, p_phone text, p_email text default '', p_instagram text default '', p_notes text default '', p_source text default 'Booking link')
returns table(booking_id uuid, manage_token uuid)
language plpgsql security definer set search_path = public as $$
declare s stylists; sv services; dow int; hrs jsonb; open_m int; close_m int; now_l timestamp; cid uuid; bid uuid; tok uuid; needs_dep boolean; method text;
begin
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_phone), '') = '' then raise exception 'Please add your name and mobile number.'; end if;
  select * into s from stylists where slug = p_slug and active;
  if not found then raise exception 'This booking page is not available.'; end if;
  select * into sv from services where id = p_service and stylist_id = s.id and active and not wedding;
  if not found then raise exception 'That service is not available to book online.'; end if;

  perform pg_advisory_xact_lock(hashtext(s.id::text || p_day::text));   -- one booking at a time per stylist per day

  dow := extract(dow from p_day)::int;
  hrs := s.hours -> dow::text;
  if hrs is null or jsonb_typeof(hrs) <> 'array' then raise exception 'Closed on that day.'; end if;
  open_m := split_part(hrs->>0, ':', 1)::int * 60 + split_part(hrs->>0, ':', 2)::int;
  close_m := split_part(hrs->>1, ':', 1)::int * 60 + split_part(hrs->>1, ':', 2)::int;
  if p_start < open_m or p_start + sv.mins > close_m then raise exception 'That time is outside opening hours.'; end if;

  now_l := now() at time zone 'Europe/London';
  if (p_day + make_interval(mins => p_start)) < now_l + make_interval(hours => s.min_notice_hours) then
    raise exception 'That time is too soon to book online.'; end if;
  if p_day > now_l::date + s.days_ahead then raise exception 'That date is too far ahead.'; end if;

  if s.lunch is not null and jsonb_typeof(s.lunch) = 'array' then
    if p_start < (split_part(s.lunch->>1, ':', 1)::int * 60 + split_part(s.lunch->>1, ':', 2)::int)
       and p_start + sv.mins > (split_part(s.lunch->>0, ':', 1)::int * 60 + split_part(s.lunch->>0, ':', 2)::int) then
      raise exception 'That time overlaps a break.'; end if;
  end if;
  if exists (select 1 from public_busy(p_slug, p_day, p_day) x where p_start < x.end_min and p_start + sv.mins > x.start_min) then
    raise exception 'Sorry, that time was just taken. Please pick another.'; end if;

  method := case when s.deposit_method = 'manual' and s.manual_ready then 'manual'
                 when s.deposit_method = 'stripe' and s.stripe_ready and coalesce(s.stripe_account_id, '') <> '' then 'stripe' end;
  needs_dep := sv.deposit > 0 and method is not null;
  cid := upsert_client(s.id, trim(p_name), trim(p_phone), trim(p_email), trim(p_instagram), p_source);
  insert into bookings (stylist_id, client_id, service_id, service_name, price, deposit, day, start_min, end_min, source, notes, status, hold_until, deposit_method)
  values (s.id, cid, sv.id, sv.name, sv.price, sv.deposit, p_day, p_start, p_start + sv.mins, coalesce(p_source, 'Booking link'), coalesce(p_notes, ''),
          case when needs_dep then 'pending' else 'booked' end,
          case when not needs_dep then null when method = 'manual' then now() + make_interval(hours => s.manual_hold_hours) else now() + interval '35 minutes' end,
          case when needs_dep then method end)
  returning id, bookings.manage_token into bid, tok;
  if coalesce(trim(p_notes), '') <> '' then
    update clients set notes = trim(both E'\n' from notes || E'\n' || 'From booking: ' || trim(p_notes)) where id = cid;
  end if;
  return query select bid, tok;
end $$;


-- What a client sees on their "manage booking" link, now with how to pay a bank-transfer deposit while it is held.
drop function if exists get_booking(uuid);
create function get_booking(p_token uuid)
returns table(service_name text, price numeric, deposit numeric, day date, start_min int, end_min int, status text,
              business_name text, stylist_name text, slug text, area text, cancel_hours int, client_name text,
              deposit_paid boolean, deposit_refunded boolean, hold_until timestamptz,
              deposit_method text, pay_reference text, pay_account_name text, pay_sort_code text, pay_account_number text, pay_link text)
language sql stable security definer set search_path = public as $$
  select b.service_name, b.price, b.deposit, b.day, b.start_min, b.end_min,
         case when b.status = 'pending' and b.hold_until <= now() then 'expired' else b.status end,
         s.business_name, s.stylist_name, s.slug, s.area, s.cancel_hours, coalesce(c.name, ''),
         b.deposit_paid, b.deposit_refunded, b.hold_until, b.deposit_method,
         deposit_reference(s.business_name, b.manage_token),
         -- bank details only while this client still owes the deposit
         case when live then p.account_name end, case when live then p.sort_code end,
         case when live then p.account_number end, case when live then p.pay_link end
    from bookings b join stylists s on s.id = b.stylist_id left join clients c on c.id = b.client_id
    left join stylist_payment_details p on p.stylist_id = s.id
    cross join lateral (select b.deposit_method = 'manual' and b.status = 'pending' and b.hold_until > now() as live) l
   where b.manage_token = p_token;
$$;

revoke all on function save_deposit_settings(uuid, text, text, text, text, text, int) from public, anon;
revoke all on function mark_deposit_received(uuid) from public, anon;
revoke all on function mark_deposit_refunded(uuid) from public, anon;
grant execute on function save_deposit_settings(uuid, text, text, text, text, text, int) to authenticated;
grant execute on function mark_deposit_received(uuid) to authenticated;
grant execute on function mark_deposit_refunded(uuid) to authenticated;
grant execute on function create_booking(text, uuid, date, int, text, text, text, text, text, text) to anon, authenticated;
grant execute on function get_booking(uuid) to anon, authenticated;
