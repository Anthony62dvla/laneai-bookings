-- Lane AI Bookings: initial schema
-- Run this once in Supabase: SQL Editor > New query > paste > Run.
-- Times are stored as a local date (Europe/London) plus minutes from midnight.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Admins (Lane). Add your login email once:
--   insert into app_admins (email) values ('you@example.com');
-- ---------------------------------------------------------------------------
create table if not exists app_admins (
  email text primary key
);
alter table app_admins enable row level security;
-- no policies: only the SQL editor / service role can read or write it

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_admins where lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')));
$$;

-- ---------------------------------------------------------------------------
-- Stylists (one row per business / booking page)
-- ---------------------------------------------------------------------------
create table if not exists stylists (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null check (slug ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
  owner uuid references auth.users(id) on delete set null,
  owner_email text not null,
  business_name text not null,
  stylist_name text not null,
  tagline text default '',
  instagram text default '',
  area text default '',
  phone text default '',
  logo_url text default '',
  gallery jsonb not null default '[]',           -- [{ "src": "...", "label": "..." }]
  hours jsonb not null default '{"0":null,"1":null,"2":["10:00","18:00"],"3":["10:00","18:00"],"4":["10:00","18:00"],"5":["10:00","18:00"],"6":["10:00","17:00"]}',
  lunch jsonb,                                   -- ["13:00","13:30"] or null
  cancel_hours int not null default 48,
  min_notice_hours int not null default 2,
  days_ahead int not null default 42,
  plan text not null default 'founding_free' check (plan in ('founding_free','solo','studio','paused')),
  plan_note text default '',
  plan_until date,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table stylists enable row level security;

create or replace function owns_stylist(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from stylists where id = sid and owner = auth.uid()) or is_admin();
$$;

drop policy if exists "public reads active stylists" on stylists;
create policy "public reads active stylists" on stylists for select using (active or owner = auth.uid() or is_admin());
drop policy if exists "owner updates own stylist" on stylists;
create policy "owner updates own stylist" on stylists for update using (owner = auth.uid() or is_admin()) with check (owner = auth.uid() or is_admin());
drop policy if exists "admin inserts stylists" on stylists;
create policy "admin inserts stylists" on stylists for insert with check (is_admin());
drop policy if exists "admin deletes stylists" on stylists;
create policy "admin deletes stylists" on stylists for delete using (is_admin());

-- Stylists may not change their own plan; only admins can.
-- Runs as the caller (no security definer) so the SQL editor and service role are not blocked.
create or replace function guard_plan() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user in ('anon', 'authenticated') and not is_admin() and (new.plan is distinct from old.plan or new.plan_until is distinct from old.plan_until
      or new.active is distinct from old.active or new.slug is distinct from old.slug
      or new.owner_email is distinct from old.owner_email or new.owner is distinct from old.owner) then
    raise exception 'Only an admin can change plan, status, link or owner';
  end if;
  return new;
end $$;
drop trigger if exists stylists_guard_plan on stylists;
create trigger stylists_guard_plan before update on stylists for each row execute function guard_plan();

-- Link ownership by email: when the stylist logs in for the first time, or when an admin creates a stylist for an existing user.
create or replace function link_owner_on_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update stylists set owner = new.id where owner is null and lower(owner_email) = lower(new.email);
  return new;
end $$;
drop trigger if exists on_auth_user_created_link on auth.users;
create trigger on_auth_user_created_link after insert on auth.users for each row execute function link_owner_on_user();

create or replace function link_owner_on_stylist() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.owner is null then
    select id into new.owner from auth.users where lower(email) = lower(new.owner_email) limit 1;
  end if;
  return new;
end $$;
drop trigger if exists stylists_link_owner on stylists;
create trigger stylists_link_owner before insert or update of owner_email on stylists for each row execute function link_owner_on_stylist();

-- ---------------------------------------------------------------------------
-- Services
-- ---------------------------------------------------------------------------
create table if not exists services (
  id uuid primary key default gen_random_uuid(),
  stylist_id uuid not null references stylists(id) on delete cascade,
  category text not null default 'Services',
  name text not null,
  mins int not null check (mins between 5 and 720),
  price numeric(8,2) not null default 0,
  price_to numeric(8,2),
  deposit numeric(8,2) not null default 0,
  colour boolean not null default false,        -- needs a patch test
  wedding boolean not null default false,       -- on-location wedding service, booked by request
  sort int not null default 0,
  active boolean not null default true
);
create index if not exists services_stylist on services(stylist_id, sort);
alter table services enable row level security;
drop policy if exists "public reads services" on services;
create policy "public reads services" on services for select using (
  (active and exists (select 1 from stylists s where s.id = stylist_id and s.active)) or owns_stylist(stylist_id));
drop policy if exists "owner manages services" on services;
create policy "owner manages services" on services for all using (owns_stylist(stylist_id)) with check (owns_stylist(stylist_id));

-- ---------------------------------------------------------------------------
-- Clients, formulas, bookings, waitlist, wedding requests (private to the stylist)
-- ---------------------------------------------------------------------------
create table if not exists clients (
  id uuid primary key default gen_random_uuid(),
  stylist_id uuid not null references stylists(id) on delete cascade,
  name text not null,
  phone text not null default '',
  email text not null default '',
  instagram text not null default '',
  allergies text not null default '',
  notes text not null default '',
  source text not null default 'Booking link',
  created_at timestamptz not null default now()
);
create index if not exists clients_stylist on clients(stylist_id, name);
create unique index if not exists clients_phone on clients(stylist_id, regexp_replace(phone, '\D', '', 'g')) where phone <> '';
alter table clients enable row level security;
drop policy if exists "owner manages clients" on clients;
create policy "owner manages clients" on clients for all using (owns_stylist(stylist_id)) with check (owns_stylist(stylist_id));

create table if not exists formulas (
  id uuid primary key default gen_random_uuid(),
  stylist_id uuid not null references stylists(id) on delete cascade,
  client_id uuid not null references clients(id) on delete cascade,
  made_on date not null default (now() at time zone 'Europe/London')::date,
  body text not null
);
alter table formulas enable row level security;
drop policy if exists "owner manages formulas" on formulas;
create policy "owner manages formulas" on formulas for all using (owns_stylist(stylist_id)) with check (owns_stylist(stylist_id));

create table if not exists bookings (
  id uuid primary key default gen_random_uuid(),
  stylist_id uuid not null references stylists(id) on delete cascade,
  client_id uuid references clients(id) on delete set null,
  service_id uuid references services(id) on delete set null,
  service_name text not null,
  price numeric(8,2) not null default 0,
  deposit numeric(8,2) not null default 0,
  deposit_paid boolean not null default false,
  day date not null,
  start_min int not null check (start_min between 0 and 1439),
  end_min int not null check (end_min between 1 and 1440),
  status text not null default 'booked' check (status in ('booked','done','cancelled','noshow')),
  source text not null default 'Booking link',
  notes text not null default '',
  manage_token uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  seen boolean not null default false
);
create index if not exists bookings_day on bookings(stylist_id, day);
create unique index if not exists bookings_token on bookings(manage_token);
alter table bookings enable row level security;
drop policy if exists "owner manages bookings" on bookings;
create policy "owner manages bookings" on bookings for all using (owns_stylist(stylist_id)) with check (owns_stylist(stylist_id));

create table if not exists waitlist (
  id uuid primary key default gen_random_uuid(),
  stylist_id uuid not null references stylists(id) on delete cascade,
  name text not null,
  phone text not null,
  service_id uuid references services(id) on delete set null,
  preference text not null default 'Any time',
  created_at timestamptz not null default now()
);
alter table waitlist enable row level security;
drop policy if exists "owner manages waitlist" on waitlist;
create policy "owner manages waitlist" on waitlist for all using (owns_stylist(stylist_id)) with check (owns_stylist(stylist_id));

create table if not exists wedding_requests (
  id uuid primary key default gen_random_uuid(),
  stylist_id uuid not null references stylists(id) on delete cascade,
  name text not null,
  phone text not null,
  email text not null default '',
  wedding_day date not null,
  ready_by text not null default '11:00',
  venue text not null default '',
  items jsonb not null default '[]',             -- [{ "service_id": "...", "name": "...", "qty": 1, "price": 0, "mins": 0, "deposit": 0 }]
  notes text not null default '',
  status text not null default 'new' check (status in ('new','accepted','declined')),
  created_at timestamptz not null default now()
);
alter table wedding_requests enable row level security;
drop policy if exists "owner manages wedding requests" on wedding_requests;
create policy "owner manages wedding requests" on wedding_requests for all using (owns_stylist(stylist_id)) with check (owns_stylist(stylist_id));

-- ---------------------------------------------------------------------------
-- Public functions used by the booking page (no login needed).
-- They run with elevated rights but only expose what a client should see.
-- ---------------------------------------------------------------------------

-- Busy time ranges for availability (no client details).
create or replace function public_busy(p_slug text, p_from date, p_to date)
returns table(day date, start_min int, end_min int)
language sql stable security definer set search_path = public as $$
  select b.day, b.start_min, b.end_min from bookings b join stylists s on s.id = b.stylist_id
   where s.slug = p_slug and s.active and b.status <> 'cancelled' and b.day between p_from and p_to
  union all
  -- accepted weddings block the morning until 90 minutes after ready-by
  select w.wedding_day, 0, least(1440, split_part(w.ready_by, ':', 1)::int * 60 + split_part(w.ready_by, ':', 2)::int + 90)
    from wedding_requests w join stylists s on s.id = w.stylist_id
   where s.slug = p_slug and s.active and w.status = 'accepted' and w.wedding_day between p_from and p_to;
$$;

create or replace function upsert_client(p_stylist uuid, p_name text, p_phone text, p_email text, p_instagram text, p_source text)
returns uuid language plpgsql security definer set search_path = public as $$
declare cid uuid;
begin
  select id into cid from clients
   where stylist_id = p_stylist and p_phone <> '' and regexp_replace(phone, '\D', '', 'g') = regexp_replace(p_phone, '\D', '', 'g') limit 1;
  if cid is null then
    insert into clients (stylist_id, name, phone, email, instagram, source)
    values (p_stylist, p_name, p_phone, coalesce(p_email, ''), coalesce(p_instagram, ''), coalesce(p_source, 'Booking link')) returning id into cid;
  else
    update clients set email = case when coalesce(p_email, '') <> '' then p_email else email end,
                       instagram = case when coalesce(p_instagram, '') <> '' then p_instagram else instagram end
     where id = cid;
  end if;
  return cid;
end $$;
revoke all on function upsert_client(uuid, text, text, text, text, text) from public, anon, authenticated;

create or replace function create_booking(p_slug text, p_service uuid, p_day date, p_start int,
  p_name text, p_phone text, p_email text default '', p_instagram text default '', p_notes text default '', p_source text default 'Booking link')
returns table(booking_id uuid, manage_token uuid)
language plpgsql security definer set search_path = public as $$
declare s stylists; sv services; dow int; hrs jsonb; open_m int; close_m int; now_l timestamp; cid uuid; bid uuid; tok uuid;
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

  cid := upsert_client(s.id, trim(p_name), trim(p_phone), trim(p_email), trim(p_instagram), p_source);
  insert into bookings (stylist_id, client_id, service_id, service_name, price, deposit, day, start_min, end_min, source, notes)
  values (s.id, cid, sv.id, sv.name, sv.price, sv.deposit, p_day, p_start, p_start + sv.mins, coalesce(p_source, 'Booking link'), coalesce(p_notes, ''))
  returning id, bookings.manage_token into bid, tok;
  if coalesce(trim(p_notes), '') <> '' then
    update clients set notes = trim(both E'\n' from notes || E'\n' || 'From booking: ' || trim(p_notes)) where id = cid;
  end if;
  return query select bid, tok;
end $$;

-- What a client sees on their "manage booking" link.
create or replace function get_booking(p_token uuid)
returns table(service_name text, price numeric, deposit numeric, day date, start_min int, end_min int, status text,
              business_name text, stylist_name text, slug text, area text, cancel_hours int, client_name text)
language sql stable security definer set search_path = public as $$
  select b.service_name, b.price, b.deposit, b.day, b.start_min, b.end_min, b.status,
         s.business_name, s.stylist_name, s.slug, s.area, s.cancel_hours, coalesce(c.name, '')
    from bookings b join stylists s on s.id = b.stylist_id left join clients c on c.id = b.client_id
   where b.manage_token = p_token;
$$;

create or replace function cancel_booking(p_token uuid)
returns text language plpgsql security definer set search_path = public as $$
declare b bookings; s stylists;
begin
  select * into b from bookings where manage_token = p_token;
  if not found then raise exception 'Booking not found.'; end if;
  if b.status <> 'booked' then return b.status; end if;
  select * into s from stylists where id = b.stylist_id;
  if (b.day + make_interval(mins => b.start_min)) < (now() at time zone 'Europe/London') + make_interval(hours => s.cancel_hours) then
    raise exception 'It is less than % hours until your appointment. Please message % directly to change it.', s.cancel_hours, s.stylist_name;
  end if;
  update bookings set status = 'cancelled', seen = false where id = b.id;
  return 'cancelled';
end $$;

create or replace function join_waitlist(p_slug text, p_service uuid, p_name text, p_phone text, p_preference text)
returns uuid language plpgsql security definer set search_path = public as $$
declare s stylists; wid uuid;
begin
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_phone), '') = '' then raise exception 'Please add your name and mobile number.'; end if;
  select * into s from stylists where slug = p_slug and active;
  if not found then raise exception 'This booking page is not available.'; end if;
  insert into waitlist (stylist_id, name, phone, service_id, preference)
  values (s.id, trim(p_name), trim(p_phone), (select id from services where id = p_service and stylist_id = s.id), coalesce(p_preference, 'Any time'))
  returning id into wid;
  return wid;
end $$;

create or replace function request_wedding(p_slug text, p_name text, p_phone text, p_email text, p_day date, p_ready text, p_venue text, p_items jsonb, p_notes text)
returns uuid language plpgsql security definer set search_path = public as $$
declare s stylists; rid uuid; clean jsonb;
begin
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_phone), '') = '' then raise exception 'Please add your name and mobile number.'; end if;
  if p_day < (now() at time zone 'Europe/London')::date then raise exception 'Please choose a future date.'; end if;
  select * into s from stylists where slug = p_slug and active;
  if not found then raise exception 'This booking page is not available.'; end if;
  -- rebuild items from the real service list so prices can't be changed by the client
  select coalesce(jsonb_agg(jsonb_build_object('service_id', sv.id, 'name', sv.name, 'qty', q.qty, 'price', sv.price, 'mins', sv.mins, 'deposit', sv.deposit)), '[]')
    into clean
    from (select (e->>'service_id')::uuid sid, greatest(0, least(20, (e->>'qty')::int)) qty from jsonb_array_elements(coalesce(p_items, '[]')) e) q
    join services sv on sv.id = q.sid and sv.stylist_id = s.id and sv.wedding
   where q.qty > 0;
  if jsonb_array_length(clean) = 0 then raise exception 'Please add at least one person.'; end if;
  insert into wedding_requests (stylist_id, name, phone, email, wedding_day, ready_by, venue, items, notes)
  values (s.id, trim(p_name), trim(p_phone), coalesce(trim(p_email), ''), p_day, coalesce(p_ready, '11:00'), coalesce(p_venue, ''), clean, coalesce(p_notes, ''))
  returning id into rid;
  return rid;
end $$;

grant execute on function public_busy(text, date, date) to anon, authenticated;
grant execute on function create_booking(text, uuid, date, int, text, text, text, text, text, text) to anon, authenticated;
grant execute on function get_booking(uuid) to anon, authenticated;
grant execute on function cancel_booking(uuid) to anon, authenticated;
grant execute on function join_waitlist(text, uuid, text, text, text) to anon, authenticated;
grant execute on function request_wedding(text, text, text, text, date, text, text, jsonb, text) to anon, authenticated;
grant execute on function is_admin() to anon, authenticated;

-- Table access for the website. Row level security above still decides which rows each person can see.
grant usage on schema public to anon, authenticated;
grant select on stylists, services to anon;
grant select, insert, update, delete on stylists, services, clients, formulas, bookings, waitlist, wedding_requests to authenticated;
