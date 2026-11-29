\set ON_ERROR_STOP 1
-- Reminders: runs after test.sql (Meggi = emvee stylist, with a client from the booking tests).
-- A fixed "now": a Tuesday at 10:00 UK time, about two weeks out.
select (current_date + ((2 - extract(dow from current_date)::int + 7) % 7) + 14) as rtue \gset
select (:'rtue'::date + time '10:00') at time zone 'Europe/London' as rnow \gset
select id as sid from stylists where slug = 'emvee' \gset
select id as cid from clients limit 1 \gset
update stylists set plan = 'solo', reminders_on = true, reminder_hours = 24 where id = :'sid';
-- due: tomorrow 10:00, booked last week
insert into bookings (stylist_id, client_id, service_name, day, start_min, end_min, created_at)
values (:'sid', :'cid', 'Due', :'rtue'::date + 1, 600, 660, :'rnow'::timestamptz - interval '7 days'),
-- not due: 25 hours away
       (:'sid', :'cid', 'Too far', :'rtue'::date + 1, 660, 720, :'rnow'::timestamptz - interval '7 days'),
-- not due: booked 30 minutes ago, inside the window
       (:'sid', :'cid', 'Booked late', :'rtue'::date + 1, 540, 590, :'rnow'::timestamptz - interval '30 minutes'),
-- not due: starts in 30 minutes
       (:'sid', :'cid', 'Too soon', :'rtue', 630, 660, :'rnow'::timestamptz - interval '7 days');
insert into bookings (stylist_id, client_id, service_name, day, start_min, end_min, created_at, status)
values (:'sid', :'cid', 'Cancelled', :'rtue'::date + 1, 480, 540, :'rnow'::timestamptz - interval '7 days', 'cancelled');

-- stylists and the public can't run it
set role authenticated;
\set ON_ERROR_STOP 0
select count(*) from claim_due_reminders(50, :'rnow');
\set ON_ERROR_STOP 1
reset role;

select 'quiet hours 22:00 (expect 0): ' || count(*) from claim_due_reminders(50, :'rnow'::timestamptz + interval '12 hours');
select 'first run claims: ' || string_agg(service_name || ' to ' || client_name || ' limit ' || text_limit || ' used ' || texts_used, ', ') from claim_due_reminders(50, :'rnow');
select 'second run (expect 0): ' || count(*) from claim_due_reminders(50, :'rnow');
select 'marked pending: ' || count(*) from bookings where reminder_channel = 'pending';

-- moving the appointment clears the reminder so it goes again
update bookings set day = day + 1 where service_name = 'Due';
select 'reset after move: ' || (reminder_sent_at is null) from bookings where service_name = 'Due';
select 'due again next day: ' || count(*) from claim_due_reminders(50, :'rnow'::timestamptz + interval '1 day');

-- reminders off / paused plan
update bookings set reminder_sent_at = null, reminder_channel = null where service_name = 'Due';
update stylists set reminders_on = false where id = :'sid';
select 'reminders off (expect 0): ' || count(*) from claim_due_reminders(50, :'rnow'::timestamptz + interval '1 day');
update stylists set reminders_on = true, plan = 'paused' where id = :'sid';
select 'paused plan (expect 0): ' || count(*) from claim_due_reminders(50, :'rnow'::timestamptz + interval '1 day');
update stylists set plan = 'solo' where id = :'sid';

-- usage counter: only sent texts this month count
insert into reminder_log (stylist_id, channel, status) values (:'sid', 'sms', 'sent'), (:'sid', 'whatsapp', 'sent'), (:'sid', 'email', 'sent'), (:'sid', 'sms', 'failed');
insert into reminder_log (stylist_id, channel, status, created_at) values (:'sid', 'sms', 'sent', now() - interval '40 days');
select 'texts this month (expect 2): ' || reminder_texts_this_month(:'sid');
select 'limits: ' || reminder_text_limit('founding_free') || '/' || reminder_text_limit('solo') || '/' || reminder_text_limit('studio') || '/' || reminder_text_limit('paused');

-- Meggi sees her log; another stylist doesn't
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false), set_config('request.jwt.claim.email', 'meggi@example.com', false);
select 'meggi log rows: ' || count(*) || ', her count: ' || reminder_texts_this_month(:'sid') from reminder_log;
update stylists set reminder_hours = 48 where id = :'sid';
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false), set_config('request.jwt.claim.email', 'other@example.com', false);
select 'other log rows (expect 0): ' || count(*) || ', count (expect 0): ' || reminder_texts_this_month(:'sid') from reminder_log;
reset role;
select 'meggi saved reminder hours: ' || reminder_hours from stylists where id = :'sid';
