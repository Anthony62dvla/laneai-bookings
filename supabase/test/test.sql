\set ON_ERROR_STOP 1
-- seed as superuser with a known email
\i supabase/seed_emvee.sql
update stylists set owner_email = 'meggi@example.com', owner = null;
insert into app_admins values ('lane@example.com');
insert into auth.users (id, email) values ('11111111-1111-1111-1111-111111111111', 'meggi@example.com');
select 'owner linked: ' || (owner = '11111111-1111-1111-1111-111111111111') from stylists;
select 'services: ' || count(*) from services;

-- next Tuesday at least 3 days away
select (current_date + ((2 - extract(dow from current_date)::int + 7) % 7) + 7) as tue \gset
set role anon;
select 'anon sees stylist: ' || count(*) from stylists;
select 'anon sees bookings (expect 0): ' || count(*) from bookings;
select 'anon sees clients (expect 0): ' || count(*) from clients;
select * from create_booking('emvee', (select id from services where name='Root colour'), :'tue', 600, 'Test Client', '07700 900111', 't@example.com', '', 'Pics in DMs');
select 'busy: ' || count(*) from public_busy('emvee', :'tue', :'tue');
\set ON_ERROR_STOP 0
select * from create_booking('emvee', (select id from services where name='Fringe trim'), :'tue', 630, 'Other', '07700 900222');
select * from create_booking('emvee', (select id from services where name='Fringe trim'), :'tue', 1140, 'Late', '07700 900222');
select * from create_booking('emvee', (select id from services where name='Bridal hair styling'), :'tue', 900, 'Wed', '07700 900222');
select * from create_booking('emvee', (select id from services where name='Fringe trim'), :'tue'::date - 1, 700, 'Mon', '07700 900222');
\set ON_ERROR_STOP 1
select * from create_booking('emvee', (select id from services where name='Fringe trim'), :'tue', 690, 'Same Phone', '07700900111');
select join_waitlist('emvee', (select id from services where name='Root colour'), 'Wait Er', '07700 900333', 'Saturdays') is not null as waitlisted;
select request_wedding('emvee', 'Bride', '07700 900444', '', :'tue'::date + 60, '11:00', 'Manor',
  (select jsonb_agg(jsonb_build_object('service_id', id, 'qty', 2, 'price', 1)) from services where name in ('Bridesmaid hair','Root colour')), '') is not null as wedding_req;
reset role;
select 'clients (expect 1, same phone merged): ' || count(*) from clients;
select 'wedding items (only wedding svc, real price): ' || items::text from wedding_requests;

-- stylist session
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false), set_config('request.jwt.claim.email', 'meggi@example.com', false);
select 'meggi sees bookings: ' || count(*) from bookings;
update services set price = 70 where name = 'Root colour';
select 'price updated: ' || price from services where name='Root colour';
\set ON_ERROR_STOP 0
update stylists set plan = 'studio';
\set ON_ERROR_STOP 1
update wedding_requests set status = 'accepted';
reset role;
select 'wedding blocks: ' || count(*) from public_busy('emvee', :'tue'::date + 60, :'tue'::date + 60);

-- another stylist can't see Meggi's data
insert into auth.users (id, email) values ('22222222-2222-2222-2222-222222222222', 'other@example.com');
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false), set_config('request.jwt.claim.email', 'other@example.com', false);
select 'other sees bookings (expect 0): ' || count(*) from bookings;
select 'other sees clients (expect 0): ' || count(*) from clients;
\set ON_ERROR_STOP 0
insert into stylists (slug, owner_email, business_name, stylist_name) values ('sneaky', 'other@example.com', 'X', 'Y');
\set ON_ERROR_STOP 1
-- admin
select set_config('request.jwt.claim.sub', gen_random_uuid()::text, false), set_config('request.jwt.claim.email', 'lane@example.com', false);
select 'admin is_admin: ' || is_admin();
insert into stylists (slug, owner_email, business_name, stylist_name) values ('studio-rose', 'other@example.com', 'Studio Rose', 'Rose');
update stylists set plan = 'solo' where slug = 'emvee';
reset role;
select slug, plan, owner is not null as linked from stylists order by slug;
select 'manage token works: ' || (select status from get_booking((select manage_token from bookings order by created_at limit 1)));
select cancel_booking((select manage_token from bookings order by created_at limit 1));
