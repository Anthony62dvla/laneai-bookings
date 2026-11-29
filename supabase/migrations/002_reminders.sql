-- Lane AI Bookings: automatic appointment reminders (text, WhatsApp or email).
-- Run once in Supabase after 001_init.sql: SQL Editor > New query > paste > Run. Safe to run again.

-- Stylist settings
alter table stylists add column if not exists reminders_on boolean not null default true;
alter table stylists add column if not exists reminder_hours int not null default 24;
do $$ begin
  alter table stylists add constraint stylists_reminder_hours check (reminder_hours between 2 and 72);
exception when duplicate_object then null; end $$;

-- Per booking: when the reminder went out and how
alter table bookings add column if not exists reminder_sent_at timestamptz;
alter table bookings add column if not exists reminder_channel text;   -- pending | sms | whatsapp | email | failed | none

-- Moving an appointment to a new day or time means it needs a fresh reminder.
create or replace function reset_reminder() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.day is distinct from old.day or new.start_min is distinct from old.start_min then
    new.reminder_sent_at := null; new.reminder_channel := null;
  end if;
  return new;
end $$;
drop trigger if exists bookings_reset_reminder on bookings;
create trigger bookings_reset_reminder before update of day, start_min on bookings for each row execute function reset_reminder();

-- One row per reminder attempt. Texts (sms, whatsapp) count toward the plan's monthly allowance; emails are free.
create table if not exists reminder_log (
  id uuid primary key default gen_random_uuid(),
  stylist_id uuid not null references stylists(id) on delete cascade,
  booking_id uuid references bookings(id) on delete set null,
  channel text not null check (channel in ('sms','whatsapp','email','none')),
  status text not null check (status in ('sent','failed','limit','no_contact')),
  detail text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists reminder_log_month on reminder_log(stylist_id, created_at);
alter table reminder_log enable row level security;
drop policy if exists "owner reads reminder log" on reminder_log;
create policy "owner reads reminder log" on reminder_log for select using (owns_stylist(stylist_id));
grant select on reminder_log to authenticated;

-- Monthly text allowance per plan (founding stylists get the Solo allowance).
create or replace function reminder_text_limit(p_plan text) returns int
language sql immutable as $$
  select case p_plan when 'studio' then 1000 when 'solo' then 300 when 'founding_free' then 300 else 0 end;
$$;

-- Texts sent this calendar month (UK time) for one stylist. Runs as the caller, so stylists only count their own.
create or replace function reminder_texts_this_month(p_stylist uuid) returns int
language sql stable set search_path = public as $$
  select count(*)::int from reminder_log
   where stylist_id = p_stylist and status = 'sent' and channel in ('sms','whatsapp')
     and created_at >= (date_trunc('month', now() at time zone 'Europe/London') at time zone 'Europe/London');
$$;

-- Used by the server every few minutes. Picks the bookings that are due a reminder, marks them so they are
-- never picked twice (even if two copies of the app are running), and returns what the message needs.
-- Due = still booked, starts more than 1 hour from now and within the stylist's reminder window,
-- and was booked before that window opened (someone booking for tomorrow doesn't need a reminder tonight).
-- Nothing is sent between 9pm and 8am UK time; those wait until 8am.
drop function if exists claim_due_reminders(int);
create or replace function claim_due_reminders(p_max int default 50, p_now timestamptz default now())
returns table(booking_id uuid, stylist_id uuid, manage_token uuid, day date, start_min int, service_name text,
              client_name text, client_phone text, client_email text,
              business_name text, stylist_name text, stylist_phone text, area text, cancel_hours int,
              text_limit int, texts_used int)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare now_l timestamp := p_now at time zone 'Europe/London';
begin
  if extract(hour from now_l) < 8 or extract(hour from now_l) >= 21 then return; end if;
  return query
  with due as (
    select b.id from bookings b join stylists s on s.id = b.stylist_id
     where b.status = 'booked' and b.reminder_sent_at is null
       and s.active and s.plan <> 'paused' and s.reminders_on
       and b.day between now_l::date and now_l::date + 4
       and (b.day + make_interval(mins => b.start_min)) > now_l + interval '1 hour'
       and (b.day + make_interval(mins => b.start_min)) <= now_l + make_interval(hours => s.reminder_hours)
       and (b.created_at at time zone 'Europe/London') <= (b.day + make_interval(mins => b.start_min)) - make_interval(hours => s.reminder_hours)
     order by b.day, b.start_min
     limit greatest(1, least(p_max, 200))
     for update of b skip locked
  ), marked as (
    update bookings b set reminder_sent_at = p_now, reminder_channel = 'pending' from due where b.id = due.id
    returning b.*
  )
  select m.id, m.stylist_id, m.manage_token, m.day, m.start_min, m.service_name,
         coalesce(c.name, ''), coalesce(c.phone, ''), coalesce(c.email, ''),
         s.business_name, s.stylist_name, coalesce(s.phone, ''), coalesce(s.area, ''), s.cancel_hours,
         reminder_text_limit(s.plan), reminder_texts_this_month(s.id)
    from marked m join stylists s on s.id = m.stylist_id left join clients c on c.id = m.client_id;
end $$;

revoke all on function claim_due_reminders(int, timestamptz) from public, anon, authenticated;
revoke all on function reminder_texts_this_month(uuid) from public, anon;
grant execute on function reminder_texts_this_month(uuid) to authenticated;
grant execute on function reminder_text_limit(text) to anon, authenticated;

-- The server (service role key) sends the reminders and the booking emails. Newer Supabase projects don't grant this by default.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema public to service_role;
    grant select, insert, update, delete on all tables in schema public to service_role;
    grant execute on function claim_due_reminders(int, timestamptz) to service_role;
    grant execute on function reminder_texts_this_month(uuid) to service_role;
  end if;
end $$;
