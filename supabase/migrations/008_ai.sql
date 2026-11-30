-- Lane AI Bookings: AI writing helper and "already nearby" days for mobile stylists.
-- Run once in Supabase after 007: SQL Editor > New query > paste > Run. Safe to run again.

-- ---------------------------------------------------------------------------
-- 1) Short descriptions under each service on the booking page (the stylist can write them, or have AI write them)
-- ---------------------------------------------------------------------------
alter table services add column if not exists description text not null default '';
alter table services drop constraint if exists services_description_len;
alter table services add constraint services_description_len check (char_length(description) <= 300);

-- ---------------------------------------------------------------------------
-- 2) AI writing helper: how many times each stylist used it each month.
--    Only the server reads and writes this (no policies, so the app's public key can't touch it).
-- ---------------------------------------------------------------------------
create table if not exists ai_usage (
  stylist_id uuid not null references stylists(id) on delete cascade,
  month text not null,                         -- e.g. '2026-12'
  uses int not null default 0,
  input_tokens bigint not null default 0,
  output_tokens bigint not null default 0,
  primary key (stylist_id, month)
);
alter table ai_usage enable row level security;
revoke all on ai_usage from anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on ai_usage to service_role;
  end if;
end $$;

-- Adds one use, but only if the stylist is under their monthly allowance and everyone together is under the
-- monthly total. Returns the uses left for this stylist, or -1 (stylist's allowance used) / -2 (monthly total reached).
create or replace function ai_take_use(p_stylist uuid, p_month text, p_limit int, p_total int)
returns int language plpgsql security definer set search_path = public as $$
declare used int; everyone int;
begin
  perform pg_advisory_xact_lock(hashtext('ai_usage:' || p_month));
  select coalesce(sum(uses), 0) into everyone from ai_usage where month = p_month;
  if everyone >= p_total then return -2; end if;
  insert into ai_usage (stylist_id, month, uses) values (p_stylist, p_month, 0) on conflict do nothing;
  select uses into used from ai_usage where stylist_id = p_stylist and month = p_month for update;
  if used >= p_limit then return -1; end if;
  update ai_usage set uses = uses + 1 where stylist_id = p_stylist and month = p_month;
  return p_limit - used - 1;
end $$;
revoke all on function ai_take_use(uuid, text, int, int) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3) Mobile stylists: which days the stylist is already booked near this client (within 3 miles).
--    Answers only with dates, never addresses or times, so other clients stay private.
-- ---------------------------------------------------------------------------
create or replace function nearby_days(p_slug text, p_lat double precision, p_lng double precision, p_from date, p_to date)
returns table(day date) language sql stable security definer set search_path = public as $$
  select distinct b.day from bookings b join stylists s on s.id = b.stylist_id
   where s.slug = p_slug and s.active and b.at_client and booking_holds_time(b)
     and b.day between p_from and least(p_to, p_from + 90)
     and b.lat is not null and p_lat is not null
     and miles_between(b.lat, b.lng, p_lat, p_lng) <= 3
$$;
grant execute on function nearby_days(text, double precision, double precision, date, date) to anon, authenticated;
