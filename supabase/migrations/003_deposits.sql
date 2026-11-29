-- Lane AI Bookings: card deposits through Stripe Connect.
-- Run this once in Supabase after 001_init.sql (and 002 if present): SQL Editor > New query > paste > Run.
-- Safe to run again.
--
-- How it works: each stylist connects her own Stripe account. When a client books a service with a deposit,
-- the slot is held for 35 minutes as 'pending' while they pay on Stripe's checkout page. The money goes
-- straight to the stylist's Stripe account; Lane AI takes no cut. Stripe tells our server when it is paid.

-- Stylist's Stripe account. Only the server (service role) or an admin can set these.
alter table stylists add column if not exists stripe_account_id text;
alter table stylists add column if not exists stripe_ready boolean not null default false;

-- Booking payment state.
alter table bookings add column if not exists hold_until timestamptz;
alter table bookings add column if not exists stripe_session_id text;
alter table bookings add column if not exists stripe_payment_intent text;
alter table bookings add column if not exists deposit_paid_at timestamptz;
alter table bookings add column if not exists deposit_refunded boolean not null default false;

alter table bookings drop constraint if exists bookings_status_check;
alter table bookings add constraint bookings_status_check check (status in ('pending','booked','done','cancelled','noshow','expired'));

-- Stylists may not change their own plan or Stripe connection; only admins and the server can.
create or replace function guard_plan() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') and not is_admin() and (new.plan is distinct from old.plan or new.plan_until is distinct from old.plan_until
      or new.active is distinct from old.active or new.slug is distinct from old.slug
      or new.owner_email is distinct from old.owner_email or new.owner is distinct from old.owner
      or new.stripe_account_id is distinct from old.stripe_account_id or new.stripe_ready is distinct from old.stripe_ready) then
    raise exception 'Only an admin can change plan, status, link, owner or payments account';
  end if;
  return new;
end $$;

-- Stylists may not mark a deposit as paid or refunded from the dashboard; only Stripe (via the server) can.
create or replace function guard_deposit() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') and (new.deposit_paid is distinct from old.deposit_paid
      or new.deposit_paid_at is distinct from old.deposit_paid_at or new.deposit_refunded is distinct from old.deposit_refunded
      or new.stripe_session_id is distinct from old.stripe_session_id or new.stripe_payment_intent is distinct from old.stripe_payment_intent) then
    raise exception 'Deposit payments can only be changed by Stripe';
  end if;
  return new;
end $$;
drop trigger if exists bookings_guard_deposit on bookings;
create trigger bookings_guard_deposit before update on bookings for each row execute function guard_deposit();

-- A booking takes up time if it is live, or still inside its payment hold.
create or replace function booking_holds_time(b bookings) returns boolean
language sql stable set search_path = public as $$
  select b.status in ('booked','done','noshow') or (b.status = 'pending' and b.hold_until > now());
$$;

create or replace function public_busy(p_slug text, p_from date, p_to date)
returns table(day date, start_min int, end_min int)
language sql stable security definer set search_path = public as $$
  select b.day, b.start_min, b.end_min from bookings b join stylists s on s.id = b.stylist_id
   where s.slug = p_slug and s.active and booking_holds_time(b) and b.day between p_from and p_to
  union all
  -- accepted weddings block the morning until 90 minutes after ready-by
  select w.wedding_day, 0, least(1440, split_part(w.ready_by, ':', 1)::int * 60 + split_part(w.ready_by, ':', 2)::int + 90)
    from wedding_requests w join stylists s on s.id = w.stylist_id
   where s.slug = p_slug and s.active and w.status = 'accepted' and w.wedding_day between p_from and p_to;
$$;

-- Same as before, plus: a service with a deposit, at a stylist whose Stripe is ready, starts as 'pending'.
create or replace function create_booking(p_slug text, p_service uuid, p_day date, p_start int,
  p_name text, p_phone text, p_email text default '', p_instagram text default '', p_notes text default '', p_source text default 'Booking link')
returns table(booking_id uuid, manage_token uuid)
language plpgsql security definer set search_path = public as $$
declare s stylists; sv services; dow int; hrs jsonb; open_m int; close_m int; now_l timestamp; cid uuid; bid uuid; tok uuid; needs_dep boolean;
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

  needs_dep := sv.deposit > 0 and s.stripe_ready and coalesce(s.stripe_account_id, '') <> '';
  cid := upsert_client(s.id, trim(p_name), trim(p_phone), trim(p_email), trim(p_instagram), p_source);
  insert into bookings (stylist_id, client_id, service_id, service_name, price, deposit, day, start_min, end_min, source, notes, status, hold_until)
  values (s.id, cid, sv.id, sv.name, sv.price, sv.deposit, p_day, p_start, p_start + sv.mins, coalesce(p_source, 'Booking link'), coalesce(p_notes, ''),
          case when needs_dep then 'pending' else 'booked' end, case when needs_dep then now() + interval '35 minutes' end)
  returning id, bookings.manage_token into bid, tok;
  if coalesce(trim(p_notes), '') <> '' then
    update clients set notes = trim(both E'\n' from notes || E'\n' || 'From booking: ' || trim(p_notes)) where id = cid;
  end if;
  return query select bid, tok;
end $$;

-- What a client sees on their "manage booking" link (now includes deposit state).
drop function if exists get_booking(uuid);
create function get_booking(p_token uuid)
returns table(service_name text, price numeric, deposit numeric, day date, start_min int, end_min int, status text,
              business_name text, stylist_name text, slug text, area text, cancel_hours int, client_name text,
              deposit_paid boolean, deposit_refunded boolean, hold_until timestamptz)
language sql stable security definer set search_path = public as $$
  select b.service_name, b.price, b.deposit, b.day, b.start_min, b.end_min,
         case when b.status = 'pending' and b.hold_until <= now() then 'expired' else b.status end,
         s.business_name, s.stylist_name, s.slug, s.area, s.cancel_hours, coalesce(c.name, ''),
         b.deposit_paid, b.deposit_refunded, b.hold_until
    from bookings b join stylists s on s.id = b.stylist_id left join clients c on c.id = b.client_id
   where b.manage_token = p_token;
$$;

-- A client can also let go of an unpaid hold.
create or replace function cancel_booking(p_token uuid)
returns text language plpgsql security definer set search_path = public as $$
declare b bookings; s stylists;
begin
  select * into b from bookings where manage_token = p_token;
  if not found then raise exception 'Booking not found.'; end if;
  if b.status = 'pending' then update bookings set status = 'expired' where id = b.id; return 'expired'; end if;
  if b.status <> 'booked' then return b.status; end if;
  select * into s from stylists where id = b.stylist_id;
  if (b.day + make_interval(mins => b.start_min)) < (now() at time zone 'Europe/London') + make_interval(hours => s.cancel_hours) then
    raise exception 'It is less than % hours until your appointment. Please message % directly to change it.', s.cancel_hours, s.stylist_name;
  end if;
  update bookings set status = 'cancelled', seen = false where id = b.id;
  return 'cancelled';
end $$;

grant execute on function public_busy(text, date, date) to anon, authenticated;
grant execute on function create_booking(text, uuid, date, int, text, text, text, text, text, text) to anon, authenticated;
grant execute on function get_booking(uuid) to anon, authenticated;
grant execute on function cancel_booking(uuid) to anon, authenticated;
