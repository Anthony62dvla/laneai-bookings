-- Lane AI Bookings: mobile stylists. Clients can book the stylist to come to their address, and the dashboard plans the day
-- by location with Google Maps links (free: no Google API key, no cost to Lane AI).
-- Run once in Supabase after 006: SQL Editor > New query > paste > Run. Safe to run again.
--
-- How it works:
--  * The stylist picks where appointments happen: at her salon/home ('salon', the default, nothing changes),
--    at the client's address ('mobile'), or both, with the client choosing ('both').
--  * A mobile stylist can set how far she travels (miles from her private starting postcode) and how many minutes to keep
--    free between appointments for travel. Postcodes are turned into map points in the browser with postcodes.io (free).
--  * A booking at the client's address keeps that travel time free before and after it, so the stylist isn't double-booked
--    across town.

-- ---------------------------------------------------------------------------
-- 1) Stylist settings (public: the booking page needs them)
-- ---------------------------------------------------------------------------
alter table stylists add column if not exists visit_mode text not null default 'salon';
alter table stylists drop constraint if exists stylists_visit_mode;
alter table stylists add constraint stylists_visit_mode check (visit_mode in ('salon','mobile','both'));
alter table stylists add column if not exists travel_miles int;                          -- null = no limit
alter table stylists drop constraint if exists stylists_travel_miles;
alter table stylists add constraint stylists_travel_miles check (travel_miles is null or travel_miles between 1 and 200);
alter table stylists add column if not exists travel_mins int not null default 20;        -- kept free either side of a home visit
alter table stylists drop constraint if exists stylists_travel_mins;
alter table stylists add constraint stylists_travel_mins check (travel_mins between 0 and 120);

-- Where the stylist starts her day. Private: often her home, so clients never see it.
create table if not exists stylist_base (
  stylist_id uuid primary key references stylists(id) on delete cascade,
  postcode text not null default '',
  lat double precision,
  lng double precision,
  updated_at timestamptz not null default now()
);
alter table stylist_base enable row level security;
drop policy if exists "owner manages base" on stylist_base;
create policy "owner manages base" on stylist_base for all using (owns_stylist(stylist_id)) with check (owns_stylist(stylist_id));
grant select, insert, update, delete on stylist_base to authenticated;

-- ---------------------------------------------------------------------------
-- 2) Where each appointment happens
-- ---------------------------------------------------------------------------
alter table bookings add column if not exists at_client boolean not null default false;
alter table bookings add column if not exists address text not null default '';
alter table bookings add column if not exists postcode text not null default '';
alter table bookings add column if not exists lat double precision;
alter table bookings add column if not exists lng double precision;

-- The client's last address, so the stylist can re-use it when adding a booking herself.
alter table clients add column if not exists address text not null default '';
alter table clients add column if not exists postcode text not null default '';
alter table clients add column if not exists lat double precision;
alter table clients add column if not exists lng double precision;

-- Straight-line distance in miles.
create or replace function miles_between(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 3958.8 * 2 * asin(sqrt(power(sin(radians(lat2 - lat1) / 2), 2)
       + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)));
$$;

-- Does this stylist travel to that point? Answers only yes or no, so the stylist's starting point stays private.
create or replace function travel_ok(p_slug text, p_lat double precision, p_lng double precision)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select s.travel_miles is null or b.lat is null or p_lat is null
           or miles_between(b.lat, b.lng, p_lat, p_lng) <= s.travel_miles + 0.5
      from stylists s left join stylist_base b on b.stylist_id = s.id
     where s.slug = p_slug and s.active), false);
$$;

-- ---------------------------------------------------------------------------
-- 3) Availability: busy times now say which ones are away from base (they need travel time either side)
-- ---------------------------------------------------------------------------
drop function if exists public_busy(text, date, date);
create function public_busy(p_slug text, p_from date, p_to date)
returns table(day date, start_min int, end_min int, away boolean)
language sql stable security definer set search_path = public as $$
  select b.day, b.start_min, b.end_min, b.at_client from bookings b join stylists s on s.id = b.stylist_id
   where s.slug = p_slug and s.active and booking_holds_time(b) and b.day between p_from and p_to
  union all
  -- accepted weddings block the morning until 90 minutes after ready-by
  select w.wedding_day, 0, least(1440, split_part(w.ready_by, ':', 1)::int * 60 + split_part(w.ready_by, ':', 2)::int + 90), true
    from wedding_requests w join stylists s on s.id = w.stylist_id
   where s.slug = p_slug and s.active and w.status = 'accepted' and w.wedding_day between p_from and p_to;
$$;

-- ---------------------------------------------------------------------------
-- 4) Booking: same as 004, plus where it happens. Old callers (no address) still work for salon bookings.
-- ---------------------------------------------------------------------------
drop function if exists create_booking(text, uuid, date, int, text, text, text, text, text, text);
create or replace function create_booking(p_slug text, p_service uuid, p_day date, p_start int,
  p_name text, p_phone text, p_email text default '', p_instagram text default '', p_notes text default '', p_source text default 'Booking link',
  p_at_client boolean default null, p_address text default '', p_postcode text default '', p_lat double precision default null, p_lng double precision default null)
returns table(booking_id uuid, manage_token uuid)
language plpgsql security definer set search_path = public as $$
declare s stylists; sv services; dow int; hrs jsonb; open_m int; close_m int; now_l timestamp; cid uuid; bid uuid; tok uuid; needs_dep boolean; method text;
        v_away boolean; addr text := trim(coalesce(p_address, '')); pc text := upper(trim(coalesce(p_postcode, ''))); v_lat double precision; v_lng double precision;
begin
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_phone), '') = '' then raise exception 'Please add your name and mobile number.'; end if;
  if p_day is null or p_start is null then raise exception 'Please pick a time.'; end if;
  select * into s from stylists where slug = p_slug and active;
  if not found then raise exception 'This booking page is not available.'; end if;
  select * into sv from services where id = p_service and stylist_id = s.id and active and not wedding;
  if not found then raise exception 'That service is not available to book online.'; end if;

  v_away := case s.visit_mode when 'mobile' then true when 'both' then coalesce(p_at_client, false) else false end;
  if v_away then
    if addr = '' or pc = '' then raise exception 'Please add the address and postcode where % should come to.', s.stylist_name; end if;
    if p_lat between 49 and 61 and p_lng between -9 and 3 then v_lat := p_lat; v_lng := p_lng; end if;   -- UK only
    if not travel_ok(p_slug, v_lat, v_lng) then
      raise exception 'Sorry, that address is outside the area % travels to. Please message % to ask.', s.stylist_name, s.stylist_name; end if;
  end if;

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
  -- travel time is kept free either side of any appointment away from base
  if exists (select 1 from public_busy(p_slug, p_day, p_day) x,
               lateral (select case when s.visit_mode <> 'salon' and (v_away or x.away) then s.travel_mins else 0 end as pad) t
              where p_start < x.end_min + t.pad and p_start + sv.mins > x.start_min - t.pad) then
    raise exception 'Sorry, that time was just taken. Please pick another.'; end if;

  method := case when s.deposit_method = 'manual' and s.manual_ready then 'manual'
                 when s.deposit_method = 'stripe' and s.stripe_ready and coalesce(s.stripe_account_id, '') <> '' then 'stripe' end;
  needs_dep := sv.deposit > 0 and method is not null;
  cid := upsert_client(s.id, trim(p_name), trim(p_phone), trim(p_email), trim(p_instagram), p_source);
  insert into bookings (stylist_id, client_id, service_id, service_name, price, deposit, day, start_min, end_min, source, notes, status, hold_until, deposit_method,
                        at_client, address, postcode, lat, lng)
  values (s.id, cid, sv.id, sv.name, sv.price, sv.deposit, p_day, p_start, p_start + sv.mins, coalesce(p_source, 'Booking link'), coalesce(p_notes, ''),
          case when needs_dep then 'pending' else 'booked' end,
          case when not needs_dep then null when method = 'manual' then now() + make_interval(hours => s.manual_hold_hours) else now() + interval '35 minutes' end,
          case when needs_dep then method end,
          v_away, case when v_away then left(addr, 300) else '' end, case when v_away then left(pc, 10) else '' end,
          case when v_away then v_lat end, case when v_away then v_lng end)
  returning id, bookings.manage_token into bid, tok;
  if v_away then update clients set address = left(addr, 300), postcode = left(pc, 10), lat = v_lat, lng = v_lng where id = cid; end if;
  if coalesce(trim(p_notes), '') <> '' then
    update clients set notes = trim(both E'\n' from notes || E'\n' || 'From booking: ' || trim(p_notes)) where id = cid;
  end if;
  return query select bid, tok;
end $$;

-- ---------------------------------------------------------------------------
-- 5) The client's "manage booking" page also shows where the appointment is.
-- ---------------------------------------------------------------------------
drop function if exists get_booking(uuid);
create function get_booking(p_token uuid)
returns table(service_name text, price numeric, deposit numeric, day date, start_min int, end_min int, status text,
              business_name text, stylist_name text, slug text, area text, cancel_hours int, client_name text,
              deposit_paid boolean, deposit_refunded boolean, hold_until timestamptz,
              deposit_method text, pay_reference text, pay_account_name text, pay_sort_code text, pay_account_number text, pay_link text,
              at_client boolean, address text, postcode text)
language sql stable security definer set search_path = public as $$
  select b.service_name, b.price, b.deposit, b.day, b.start_min, b.end_min,
         case when b.status = 'pending' and b.hold_until <= now() then 'expired' else b.status end,
         s.business_name, s.stylist_name, s.slug, s.area, s.cancel_hours, coalesce(c.name, ''),
         b.deposit_paid, b.deposit_refunded, b.hold_until, b.deposit_method,
         deposit_reference(s.business_name, b.manage_token),
         -- bank details only while this client still owes the deposit
         case when live then p.account_name end, case when live then p.sort_code end,
         case when live then p.account_number end, case when live then p.pay_link end,
         b.at_client, b.address, b.postcode
    from bookings b join stylists s on s.id = b.stylist_id left join clients c on c.id = b.client_id
    left join stylist_payment_details p on p.stylist_id = s.id
    cross join lateral (select b.deposit_method = 'manual' and b.status = 'pending' and b.hold_until > now() as live) l
   where b.manage_token = p_token;
$$;

grant execute on function miles_between(double precision, double precision, double precision, double precision) to anon, authenticated;
grant execute on function travel_ok(text, double precision, double precision) to anon, authenticated;
grant execute on function public_busy(text, date, date) to anon, authenticated;
grant execute on function create_booking(text, uuid, date, int, text, text, text, text, text, text, boolean, text, text, double precision, double precision) to anon, authenticated;
grant execute on function get_booking(uuid) to anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on stylist_base to service_role;
  end if;
end $$;
