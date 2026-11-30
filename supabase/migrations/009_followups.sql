-- Lane AI Bookings: waitlist gap alerts, rebook reminders and reviews.
-- Run once in Supabase after 008_ai.sql: SQL Editor > New query > paste > Run. Safe to run again.
--
-- 1) Waitlist gap alerts: when a booking is cancelled, clients on the waitlist whose service and preferred times fit
--    get an email with a link straight to that time. Whoever books first gets it (create_booking already stops doubles).
-- 2) Rebook reminders: a set number of weeks after a visit (per service, e.g. 6 weeks after a cut), the client gets
--    an email with a one-tap link to book the same service again. Only if they haven't booked again since.
-- 3) Reviews: a couple of hours after a completed visit, the client is asked for a star rating. Only real bookings can
--    leave one (the link is their own booking link). Reviews show on the stylist's page and in its search data.
--    The stylist can hide a review only by giving a reason (abusive, personal details, spam, not about a visit).
-- All three are on by default, with a switch for each in Services & hours. Emails only; nothing here costs anything.

-- ---------------------------------------------------------------------------
-- Settings (stylist switches)
-- ---------------------------------------------------------------------------
alter table stylists add column if not exists gap_alerts_on boolean not null default true;
alter table stylists add column if not exists rebook_on boolean not null default true;
alter table stylists add column if not exists reviews_on boolean not null default true;
alter table stylists add column if not exists google_review_url text not null default '';
alter table stylists drop constraint if exists stylists_google_review_url;
alter table stylists add constraint stylists_google_review_url check (google_review_url = '' or (google_review_url ~ '^https://' and char_length(google_review_url) <= 300));

-- ---------------------------------------------------------------------------
-- 1) Waitlist: an email to alert, and a private token for "take me off the list"
-- ---------------------------------------------------------------------------
alter table waitlist add column if not exists email text not null default '';
alter table waitlist add column if not exists token uuid not null default gen_random_uuid();
alter table waitlist add column if not exists last_alert_at timestamptz;
alter table waitlist add column if not exists alerts_sent int not null default 0;
create unique index if not exists waitlist_token on waitlist(token);

-- Same person joining twice updates their entry instead of adding a second one.
drop function if exists join_waitlist(text, uuid, text, text, text);
create or replace function join_waitlist(p_slug text, p_service uuid, p_name text, p_phone text, p_preference text, p_email text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare s stylists; wid uuid; em text := lower(trim(coalesce(p_email, ''))); svc uuid;
begin
  if coalesce(trim(p_name), '') = '' or coalesce(trim(p_phone), '') = '' then raise exception 'Please add your name and mobile number.'; end if;
  if em <> '' and em !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then raise exception 'Please check your email address.'; end if;
  select * into s from stylists where slug = p_slug and active;
  if not found then raise exception 'This booking page is not available.'; end if;
  select id into svc from services where id = p_service and stylist_id = s.id;
  select id into wid from waitlist where stylist_id = s.id and regexp_replace(phone, '\D', '', 'g') = regexp_replace(p_phone, '\D', '', 'g') limit 1;
  if wid is null then
    insert into waitlist (stylist_id, name, phone, email, service_id, preference)
    values (s.id, left(trim(p_name), 80), left(trim(p_phone), 30), left(em, 200), svc, left(coalesce(p_preference, 'Any time'), 40))
    returning id into wid;
  else
    update waitlist set name = left(trim(p_name), 80), email = case when em <> '' then left(em, 200) else email end,
                        service_id = svc, preference = left(coalesce(p_preference, 'Any time'), 40), created_at = now()
     where id = wid;
  end if;
  return wid;
end $$;

-- "Take me off the waitlist" link in every alert. Returns the business name for the page.
create or replace function leave_waitlist(p_token uuid) returns text
language plpgsql security definer set search_path = public as $$
declare biz text;
begin
  select s.business_name into biz from waitlist w join stylists s on s.id = w.stylist_id where w.token = p_token;
  delete from waitlist where token = p_token;
  return biz;   -- null if the link was already used
end $$;

-- Does a freed time suit this waitlist preference? (the choices on the booking page)
create or replace function waitlist_pref_ok(p_pref text, p_day date, p_start int) returns boolean
language sql immutable as $$
  select case coalesce(p_pref, 'Any time')
    when 'Weekday mornings' then extract(dow from p_day) between 1 and 5 and p_start < 720
    when 'Weekday afternoons' then extract(dow from p_day) between 1 and 5 and p_start >= 720 and p_start < 1020
    when 'Evenings' then p_start >= 1020
    when 'Saturdays' then extract(dow from p_day) = 6
    else true end;
$$;

-- One row per freed time, written automatically when a booked appointment is cancelled (by the client or the stylist).
create table if not exists gap_alerts (
  id uuid primary key default gen_random_uuid(),
  stylist_id uuid not null references stylists(id) on delete cascade,
  booking_id uuid references bookings(id) on delete set null,
  day date not null,
  start_min int not null,
  end_min int not null,
  status text not null default 'new' check (status in ('new','sent','skipped')),
  sent_count int not null default 0,
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
create index if not exists gap_alerts_new on gap_alerts(status, created_at) where status = 'new';
alter table gap_alerts enable row level security;
drop policy if exists "owner reads gap alerts" on gap_alerts;
create policy "owner reads gap alerts" on gap_alerts for select using (owns_stylist(stylist_id));
grant select on gap_alerts to authenticated;

create or replace function queue_gap_alert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'booked' and new.status = 'cancelled'
     and (new.day + make_interval(mins => new.start_min)) > (now() at time zone 'Europe/London') then
    insert into gap_alerts (stylist_id, booking_id, day, start_min, end_min) values (new.stylist_id, new.id, new.day, new.start_min, new.end_min);
  end if;
  return null;
end $$;
drop trigger if exists bookings_gap_alert on bookings;
create trigger bookings_gap_alert after update of status on bookings for each row execute function queue_gap_alert();

-- Used by the server every few minutes. Takes the new freed times, checks each is still free and still bookable
-- online, and returns one row per waitlist client to email (marking everything so nothing goes twice).
-- Nothing is sent between 9pm and 8am UK time; those wait until 8am.
create or replace function claim_gap_alerts(p_max int default 20, p_now timestamptz default now())
returns table(gap_id uuid, stylist_id uuid, slug text, business_name text, stylist_name text, owner_email text, logo_url text, accent text,
              day date, start_min int, end_min int, waitlist_name text, waitlist_email text, waitlist_token uuid,
              service_id uuid, service_name text)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare now_l timestamp := p_now at time zone 'Europe/London'; g gap_alerts; s stylists; n int; still_free boolean;
begin
  if extract(hour from now_l) < 8 or extract(hour from now_l) >= 21 then return; end if;
  for g in select * from gap_alerts ga where ga.status = 'new' order by ga.created_at limit greatest(1, least(p_max, 100)) for update skip locked loop
    select * into s from stylists st where st.id = g.stylist_id;
    still_free := not exists (select 1 from public_busy(s.slug, g.day, g.day) x where x.start_min < g.end_min and x.end_min > g.start_min);
    if not (s.active and s.plan <> 'paused' and s.gap_alerts_on and still_free
            and (g.day + make_interval(mins => g.start_min)) >= now_l + make_interval(hours => s.min_notice_hours)) then
      update gap_alerts set status = 'skipped', handled_at = p_now where id = g.id;
      continue;
    end if;
    return query
    with pick as (
      select w.id, w.name, w.email, w.token,
             case when sv.id is not null and sv.active and not sv.wedding and sv.mins <= g.end_min - g.start_min then sv.id end as svc_id,
             case when sv.id is not null and sv.active and not sv.wedding and sv.mins <= g.end_min - g.start_min then sv.name else '' end as svc_name
        from waitlist w left join services sv on sv.id = w.service_id
       where w.stylist_id = g.stylist_id and w.email <> ''
         and waitlist_pref_ok(w.preference, g.day, g.start_min)
         and (w.service_id is null or sv.id is null or (sv.active and not sv.wedding and sv.mins <= g.end_min - g.start_min))
         and (w.last_alert_at is null or w.last_alert_at < p_now - interval '20 minutes')
         -- already booked something since joining: leave them be
         and not exists (select 1 from bookings b join clients c on c.id = b.client_id
                          where b.stylist_id = g.stylist_id and b.status in ('booked','pending') and b.created_at > w.created_at
                            and c.phone <> '' and regexp_replace(c.phone, '\D', '', 'g') = regexp_replace(w.phone, '\D', '', 'g'))
       order by w.created_at
       limit 25
    ), marked as (
      update waitlist w set last_alert_at = p_now, alerts_sent = w.alerts_sent + 1 from pick where w.id = pick.id returning w.id
    )
    select g.id, s.id, s.slug, s.business_name, s.stylist_name, s.owner_email, coalesce(s.logo_url, ''), coalesce(s.accent, ''),
           g.day, g.start_min, g.end_min, pick.name, pick.email, pick.token, pick.svc_id, pick.svc_name
      from pick join marked on marked.id = pick.id;
    get diagnostics n = row_count;
    update gap_alerts set status = 'sent', sent_count = n, handled_at = p_now where id = g.id;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2) Rebook reminders
-- ---------------------------------------------------------------------------
alter table services add column if not exists rebook_weeks int;   -- null or 0 = no reminder
alter table services drop constraint if exists services_rebook_weeks;
alter table services add constraint services_rebook_weeks check (rebook_weeks is null or rebook_weeks between 0 and 52);
alter table clients add column if not exists token uuid not null default gen_random_uuid();
alter table clients add column if not exists rebook_optout boolean not null default false;
create unique index if not exists clients_token on clients(token);
alter table bookings add column if not exists rebook_sent_at timestamptz;

-- A sensible starting point from the service name, so stylists don't have to set anything. They can change it per service.
create or replace function default_rebook_weeks(p_name text, p_colour boolean, p_wedding boolean) returns int
language sql immutable as $$
  select case
    when p_wedding then null
    when p_name ~* '(remov|bridal|bride|wedding|trial|prom|occasion|consult|patch|up.?do|hair up|plait|braid)' then null
    when p_name ~* '(balayage|highlight|foil|ombr|babylight|lowlight)' then 12
    when p_name ~* 'root' then 5
    when p_name ~* 'fringe' then 4
    when p_name ~* '(extension|tape|weft|bead|move.?up|maintenance|refit)' then 8
    when p_colour or p_name ~* '(colour|color|tint|toner|gloss|glaze)' then 8
    when p_name ~* '(cut|trim|restyle|clipper|fade|crop|bob)' then 6
    else null end;
$$;

create or replace function default_rebook() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.rebook_weeks is null then new.rebook_weeks := default_rebook_weeks(new.name, new.colour, new.wedding); end if;
  return new;
end $$;
drop trigger if exists services_default_rebook on services;
create trigger services_default_rebook before insert on services for each row execute function default_rebook();
update services set rebook_weeks = default_rebook_weeks(name, colour, wedding) where rebook_weeks is null;

-- A visit counts as done when the stylist marked it complete, or it was still booked and has finished.
create or replace function visit_done(b bookings, p_now_l timestamp) returns boolean
language sql immutable as $$
  select b.status = 'done' or (b.status = 'booked' and (b.day + make_interval(mins => b.end_min)) < p_now_l);
$$;

-- Used by the server every few minutes. Due = a finished visit whose service has a rebook time, that time has come
-- (in the last 2 weeks, so turning this on never emails clients from long ago), the client has an email, hasn't
-- opted out, hasn't booked again since, and hasn't had a rebook email in the last 4 weeks. One email per client.
-- Sent between 9am and 8pm UK time.
create or replace function claim_rebook_reminders(p_max int default 50, p_now timestamptz default now())
returns table(booking_id uuid, stylist_id uuid, slug text, business_name text, stylist_name text, owner_email text, logo_url text, accent text,
              client_name text, client_email text, client_token uuid, service_id uuid, service_name text, weeks int, visit_day date)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare now_l timestamp := p_now at time zone 'Europe/London'; today date := (p_now at time zone 'Europe/London')::date;
begin
  if extract(hour from now_l) < 9 or extract(hour from now_l) >= 20 then return; end if;
  return query
  with due as (
    select b.id, b.client_id, b.day, b.start_min from bookings b
      join stylists s on s.id = b.stylist_id join services sv on sv.id = b.service_id join clients c on c.id = b.client_id
     where b.rebook_sent_at is null and visit_done(b, now_l)
       and s.active and s.plan <> 'paused' and s.rebook_on
       and coalesce(sv.rebook_weeks, 0) > 0 and sv.active
       and c.email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and not c.rebook_optout
       and b.day + sv.rebook_weeks * 7 between today - 14 and today
       and not exists (select 1 from bookings o where o.client_id = b.client_id and o.id <> b.id
                        and o.status in ('booked','pending','done') and o.day > b.day)   -- same-day services are the same visit
       and not exists (select 1 from bookings o where o.client_id = b.client_id and o.rebook_sent_at > p_now - interval '28 days')
     for update of b skip locked
  ), pick as (
    select distinct on (client_id) * from due order by client_id, day desc, start_min desc
  ), lim as (
    select * from pick limit greatest(1, least(p_max, 200))
  ), marked as (
    update bookings b set rebook_sent_at = p_now from due where b.id = due.id and due.client_id in (select client_id from lim) returning b.id
  )
  select b.id, s.id, s.slug, s.business_name, s.stylist_name, s.owner_email, coalesce(s.logo_url, ''), coalesce(s.accent, ''),
         c.name, c.email, c.token, sv.id, sv.name, sv.rebook_weeks, b.day
    from lim join bookings b on b.id = lim.id join stylists s on s.id = b.stylist_id join services sv on sv.id = b.service_id
    join clients c on c.id = b.client_id
   where exists (select 1 from marked where marked.id = lim.id);
end $$;

-- "Stop these emails" link in every rebook and review email (one switch for both).
create or replace function stop_rebook(p_token uuid) returns text
language plpgsql security definer set search_path = public as $$
declare biz text;
begin
  update clients c set rebook_optout = true from stylists s where s.id = c.stylist_id and c.token = p_token returning s.business_name into biz;
  return biz;
end $$;

-- ---------------------------------------------------------------------------
-- 3) Reviews
-- ---------------------------------------------------------------------------
alter table bookings add column if not exists review_sent_at timestamptz;

create table if not exists reviews (
  id uuid primary key default gen_random_uuid(),
  stylist_id uuid not null references stylists(id) on delete cascade,
  booking_id uuid unique references bookings(id) on delete set null,
  client_id uuid references clients(id) on delete set null,
  rating int not null check (rating between 1 and 5),
  body text not null default '' check (char_length(body) <= 600),
  author text not null default '',              -- "Sarah M."
  service_name text not null default '',
  visit_day date,
  hidden boolean not null default false,
  hidden_reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint reviews_hide_reason check (not hidden or hidden_reason in ('abusive','personal','spam','not_a_visit'))
);
create index if not exists reviews_stylist on reviews(stylist_id, created_at desc);
alter table reviews enable row level security;
drop policy if exists "owner reads reviews" on reviews;
create policy "owner reads reviews" on reviews for select using (owns_stylist(stylist_id));
drop policy if exists "owner hides reviews" on reviews;
create policy "owner hides reviews" on reviews for update using (owns_stylist(stylist_id)) with check (owns_stylist(stylist_id));
-- Stylists can read their reviews and hide or show them, but never write or change one.
revoke all on reviews from anon, authenticated;
grant select on reviews to authenticated;
grant update (hidden, hidden_reason) on reviews to authenticated;

-- What the review page shows. Works from the client's own booking link only.
create or replace function get_review(p_token uuid)
returns table(business_name text, stylist_name text, slug text, logo_url text, accent text, google_review_url text,
              service_name text, day date, client_first text, can_review boolean, reason text, rating int, body text)
language sql stable security definer set search_path = public as $$
  select s.business_name, s.stylist_name, s.slug, coalesce(s.logo_url, ''), coalesce(s.accent, ''), coalesce(s.google_review_url, ''),
         b.service_name, b.day, split_part(coalesce(c.name, ''), ' ', 1),
         ok.can, case when ok.can then '' when b.status in ('cancelled','expired','pending') then 'cancelled' when b.status = 'noshow' then 'noshow'
                      when not visit_done(b, now() at time zone 'Europe/London') then 'not_yet' else 'too_old' end,
         r.rating, r.body
    from bookings b join stylists s on s.id = b.stylist_id left join clients c on c.id = b.client_id
    left join reviews r on r.booking_id = b.id
    cross join lateral (select visit_done(b, now() at time zone 'Europe/London') and b.day >= (now() at time zone 'Europe/London')::date - 90 as can) ok
   where b.manage_token = p_token;
$$;

create or replace function submit_review(p_token uuid, p_rating int, p_body text default '')
returns text language plpgsql security definer set search_path = public as $$
declare b bookings; c clients; who text; txt text := left(trim(coalesce(p_body, '')), 600);
begin
  select * into b from bookings where manage_token = p_token;
  if not found then raise exception 'Booking not found.'; end if;
  if not visit_done(b, now() at time zone 'Europe/London') then raise exception 'You can leave a review once your appointment has happened.'; end if;
  if b.day < (now() at time zone 'Europe/London')::date - 90 then raise exception 'Reviews can be left up to 90 days after a visit.'; end if;
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'Please choose from 1 to 5 stars.'; end if;
  select * into c from clients where id = b.client_id;
  who := trim(split_part(coalesce(c.name, ''), ' ', 1) || ' ' || coalesce(left(nullif(split_part(trim(coalesce(c.name, '')), ' ', 2), ''), 1) || '.', ''));
  insert into reviews (stylist_id, booking_id, client_id, rating, body, author, service_name, visit_day)
  values (b.stylist_id, b.id, b.client_id, p_rating, txt, left(coalesce(nullif(who, ''), 'A client'), 40), b.service_name, b.day)
  on conflict (booking_id) do update set rating = excluded.rating, body = excluded.body, updated_at = now();
  return 'saved';
end $$;

-- Public: visible reviews and the average, for the booking page, salon page and search data.
create or replace function public_reviews(p_slug text, p_limit int default 20)
returns table(rating int, body text, author text, service_name text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.rating, r.body, r.author, r.service_name, r.created_at
    from reviews r join stylists s on s.id = r.stylist_id
   where s.slug = p_slug and s.active and s.reviews_on and not r.hidden
   order by (r.body <> '') desc, r.created_at desc
   limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

create or replace function review_stats(p_slug text)
returns table(n int, average numeric)
language sql stable security definer set search_path = public as $$
  select count(*)::int, round(avg(r.rating)::numeric, 1)
    from reviews r join stylists s on s.id = r.stylist_id
   where s.slug = p_slug and s.active and s.reviews_on and not r.hidden;
$$;

-- Used by the server every few minutes. Due = a finished visit (ended 2+ hours ago, within the last 3 days, so
-- turning this on never emails old clients), the client has an email, no review yet, and no review request to this
-- client in the last 60 days (regulars aren't asked every week), and the client hasn't said stop. One email per client. Sent between 9am and 8pm UK time.
drop function if exists claim_review_requests(int, timestamptz);
create or replace function claim_review_requests(p_max int default 50, p_now timestamptz default now())
returns table(booking_id uuid, manage_token uuid, stylist_id uuid, slug text, business_name text, stylist_name text, owner_email text,
              logo_url text, accent text, client_name text, client_email text, client_token uuid, service_name text, visit_day date)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare now_l timestamp := p_now at time zone 'Europe/London';
begin
  if extract(hour from now_l) < 9 or extract(hour from now_l) >= 20 then return; end if;
  return query
  with due as (
    select b.id, b.client_id, b.day, b.start_min from bookings b join stylists s on s.id = b.stylist_id join clients c on c.id = b.client_id
     where b.review_sent_at is null and visit_done(b, now_l)
       and (b.day + make_interval(mins => b.end_min)) <= now_l - interval '2 hours'
       and (b.day + make_interval(mins => b.end_min)) >= now_l - interval '3 days'
       and s.active and s.plan <> 'paused' and s.reviews_on
       and c.email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' and not c.rebook_optout
       and not exists (select 1 from reviews r where r.booking_id = b.id)
       and not exists (select 1 from bookings o where o.client_id = b.client_id and o.review_sent_at > p_now - interval '60 days')
     for update of b skip locked
  ), pick as (
    select distinct on (client_id) * from due order by client_id, day desc, start_min desc
  ), lim as (
    select * from pick limit greatest(1, least(p_max, 200))
  ), marked as (
    update bookings b set review_sent_at = p_now from due where b.id = due.id and due.client_id in (select client_id from lim) returning b.id
  )
  select b.id, b.manage_token, s.id, s.slug, s.business_name, s.stylist_name, s.owner_email, coalesce(s.logo_url, ''), coalesce(s.accent, ''),
         c.name, c.email, c.token, b.service_name, b.day
    from lim join bookings b on b.id = lim.id join stylists s on s.id = b.stylist_id join clients c on c.id = b.client_id
   where exists (select 1 from marked where marked.id = lim.id);
end $$;

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------
revoke all on function claim_gap_alerts(int, timestamptz) from public, anon, authenticated;
revoke all on function claim_rebook_reminders(int, timestamptz) from public, anon, authenticated;
revoke all on function claim_review_requests(int, timestamptz) from public, anon, authenticated;
revoke all on function queue_gap_alert() from public, anon, authenticated;
grant execute on function join_waitlist(text, uuid, text, text, text, text) to anon, authenticated;
grant execute on function leave_waitlist(uuid) to anon, authenticated;
grant execute on function stop_rebook(uuid) to anon, authenticated;
grant execute on function get_review(uuid) to anon, authenticated;
grant execute on function submit_review(uuid, int, text) to anon, authenticated;
grant execute on function public_reviews(text, int) to anon, authenticated;
grant execute on function review_stats(text) to anon, authenticated;
grant execute on function waitlist_pref_ok(text, date, int) to anon, authenticated;
grant execute on function default_rebook_weeks(text, boolean, boolean) to anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on gap_alerts, reviews to service_role;
    grant execute on function claim_gap_alerts(int, timestamptz) to service_role;
    grant execute on function claim_rebook_reminders(int, timestamptz) to service_role;
    grant execute on function claim_review_requests(int, timestamptz) to service_role;
  end if;
end $$;
