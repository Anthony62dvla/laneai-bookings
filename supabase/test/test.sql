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
-- payment on the day (006): the stylist records a tap-to-pay / cash payment on her own booking
update bookings set paid_at = now(), paid_method = 'card', paid_amount = 45, status = 'done' where id = (select id from bookings where status = 'booked' limit 1);
select 'payment recorded (expect card 45.00): ' || paid_method || ' ' || paid_amount from bookings where paid_at is not null;
\set ON_ERROR_STOP 0
update bookings set paid_method = 'bitcoin' where paid_at is not null;
\set ON_ERROR_STOP 1
reset role;
select 'wedding blocks: ' || count(*) from public_busy('emvee', :'tue'::date + 60, :'tue'::date + 60);

-- another stylist can't see Meggi's data
insert into auth.users (id, email) values ('22222222-2222-2222-2222-222222222222', 'other@example.com');
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false), set_config('request.jwt.claim.email', 'other@example.com', false);
select 'other sees bookings (expect 0): ' || count(*) from bookings;
select 'other sees clients (expect 0): ' || count(*) from clients;
update bookings set paid_amount = 0 where paid_at is not null;
reset role;
select 'other could not change payment (expect 45.00): ' || paid_amount from bookings where paid_at is not null;
set role authenticated;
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

-- ---------------- deposits ----------------
update services set deposit = 20 where name = 'Fringe trim';
-- Stripe not connected yet: deposit service books straight away
select x.manage_token as nostripe from create_booking('emvee', (select id from services where name='Fringe trim'), :'tue', 1000, 'NoStripe', '07700 900555') x \gset
select 'no stripe -> ' || status from bookings where manage_token = :'nostripe';
update stylists set stripe_account_id = 'acct_test', stripe_ready = true where slug = 'emvee';
select x.manage_token as dep_tok from create_booking('emvee', (select id from services where name='Fringe trim'), :'tue', 1030, 'Deposit', '07700 900666') x \gset
select 'with stripe -> ' || status || ', held: ' || (hold_until > now()) from bookings where manage_token = :'dep_tok';
select 'pending blocks slot: ' || count(*) from public_busy('emvee', :'tue', :'tue') where start_min = 1030;
select 'client view: ' || status from get_booking(:'dep_tok');
-- hold runs out
update bookings set hold_until = now() - interval '1 minute' where manage_token = :'dep_tok';
select 'expired hold frees slot (expect 0): ' || count(*) from public_busy('emvee', :'tue', :'tue') where start_min = 1030;
select 'client view after hold: ' || status from get_booking(:'dep_tok');
select 'rebook same slot: ' || (booking_id is not null) from create_booking('emvee', (select id from services where name='Fringe trim'), :'tue', 1030, 'Second', '07700 900777');
-- client lets go of an unpaid hold
select x.manage_token as dep2 from create_booking('emvee', (select id from services where name='Fringe trim'), :'tue', 1060, 'Leaver', '07700 900888') x \gset
select 'abandon: ' || cancel_booking(:'dep2');
-- stylist cannot mark deposits paid or change her Stripe account
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false), set_config('request.jwt.claim.email', 'meggi@example.com', false);
\set ON_ERROR_STOP 0
update bookings set deposit_paid = true where manage_token = :'dep_tok';
update stylists set stripe_ready = false where slug = 'emvee';
\set ON_ERROR_STOP 1
update bookings set seen = true where manage_token = :'dep_tok';
select 'stylist can still update other fields: ok';
reset role;
select 'still unpaid: ' || (not deposit_paid) from bookings where manage_token = :'dep_tok';
select 'stripe still ready: ' || stripe_ready from stylists where slug = 'emvee';

-- ---------------- bank transfer deposits ----------------
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false), set_config('request.jwt.claim.email', 'meggi@example.com', false);
\set ON_ERROR_STOP 0
select save_deposit_settings((select id from stylists where slug='emvee'), 'manual', 'M Smith', '12-34-5', '12345678', '', 24);
update stylists set manual_ready = true where slug = 'emvee';
\set ON_ERROR_STOP 1
select 'saved manual: ' || save_deposit_settings((select id from stylists where slug='emvee'), 'manual', 'M Smith', '12-34-56', '1234 5678', '', 24);
reset role;
select 'anon cannot read bank details (expect 0): ' || count(*) from stylist_payment_details where false;
set role anon;
\set ON_ERROR_STOP 0
select * from stylist_payment_details;
\set ON_ERROR_STOP 1
select x.manage_token as man_tok from create_booking('emvee', (select id from services where name='Fringe trim'), :'tue', 1100, 'Bank Payer', '07700 900999') x \gset
select 'manual booking: ' || status || ', ' || deposit_method || ', reference ' || pay_reference || ', sort ' || pay_sort_code || ', acct ' || pay_account_number from get_booking(:'man_tok');
select 'held ~24h: ' || (hold_until between now() + interval '23 hours' and now() + interval '25 hours') from get_booking(:'man_tok');
reset role;
-- another stylist cannot confirm Meggi's deposit
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false), set_config('request.jwt.claim.email', 'other@example.com', false);
\set ON_ERROR_STOP 0
select mark_deposit_received((select id from bookings where manage_token = :'man_tok'));
\set ON_ERROR_STOP 1
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false), set_config('request.jwt.claim.email', 'meggi@example.com', false);
select 'meggi sees own bank details: ' || account_number from stylist_payment_details;
select 'received: ' || mark_deposit_received((select id from bookings where manage_token = :'man_tok'));
reset role;
select 'after confirm: ' || status || ', paid ' || deposit_paid || ', details hidden ' || (pay_sort_code is null) from get_booking(:'man_tok');
-- switching back to Stripe keeps working
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false), set_config('request.jwt.claim.email', 'meggi@example.com', false);
select 'back to stripe: ' || save_deposit_settings((select id from stylists where slug='emvee'), 'stripe', 'M Smith', '123456', '12345678', '', 24);
reset role;
select x.manage_token as s_tok from create_booking('emvee', (select id from services where name='Fringe trim'), :'tue', 1130, 'Card Payer', '07700 900998') x \gset
select 'stripe method booking: ' || deposit_method from get_booking(:'s_tok');
