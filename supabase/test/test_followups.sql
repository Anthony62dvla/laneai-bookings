\set ON_ERROR_STOP 1
-- Waitlist gap alerts, rebook reminders and reviews (009). Runs after the other tests on its own stylist.
-- A fixed "now" of today at noon UK time, so the sending hours never get in the way.
select ((now() at time zone 'Europe/London')::date + time '12:00') at time zone 'Europe/London' as noon \gset
select (now() at time zone 'Europe/London')::date as today \gset
-- next Tuesday at least 3 days away
select (:'today'::date + 3 + ((2 - extract(dow from :'today'::date + 3)::int + 7) % 7)) as tue \gset
insert into auth.users (id, email) values ('2f2f2f2f-0000-4000-8000-000000000009', 'fu@example.com');
insert into stylists (slug, owner_email, business_name, stylist_name, min_notice_hours,
  hours) values ('fu-salon', 'fu@example.com', 'Follow Up Hair', 'Fay',
  0, '{"0":["09:00","18:00"],"1":["09:00","18:00"],"2":["09:00","18:00"],"3":["09:00","18:00"],"4":["09:00","18:00"],"5":["09:00","18:00"],"6":["09:00","18:00"]}');
select id as fsid from stylists where slug = 'fu-salon' \gset
insert into services (stylist_id, name, mins, price, colour, sort) values
  (:'fsid', 'Cut & blow-dry', 60, 45, false, 0), (:'fsid', 'Blow-dry', 45, 30, false, 1), (:'fsid', 'Root colour', 90, 65, true, 2), (:'fsid', 'Bridal trial', 60, 80, false, 3);
select 'default rebook weeks: ' || string_agg(name || '=' || coalesce(rebook_weeks::text, 'off'), ', ' order by sort) from services where stylist_id = :'fsid';
select 'more defaults: ' || default_rebook_weeks('Balayage & toner', true, false) || ',' || default_rebook_weeks('Fringe trim', false, false) || ',' || default_rebook_weeks('Tape extension move up', false, false) || ',' || coalesce(default_rebook_weeks('Extension removal', false, false)::text, 'off');
select id as cut from services where stylist_id = :'fsid' and name = 'Cut & blow-dry' \gset
select id as blow from services where stylist_id = :'fsid' and name = 'Blow-dry' \gset
select id as roots from services where stylist_id = :'fsid' and name = 'Root colour' \gset

-- ---------------- Waitlist gap alerts ----------------
set role anon;
select 'joined: ' || (join_waitlist('fu-salon', null, 'Amy Any', '07700 900601', 'Any time', 'amy@example.com') is not null);
select 'joined: ' || (join_waitlist('fu-salon', :'blow', 'Sat Only', '07700 900602', 'Saturdays', 'sat@example.com') is not null);
select 'joined: ' || (join_waitlist('fu-salon', :'roots', 'Long Service', '07700 900603', 'Any time', 'long@example.com') is not null);
select 'joined: ' || (join_waitlist('fu-salon', :'cut', 'No Email', '07700 900604', 'Any time') is not null);
select 'joined: ' || (join_waitlist('fu-salon', :'cut', 'Cut Morning', '07700 900605', 'Weekday mornings', 'cut@example.com') is not null);
-- joining again updates rather than duplicates
select 'rejoined: ' || (join_waitlist('fu-salon', :'cut', 'Amy Any', '07700900601', 'Any time', 'AMY2@example.com') is not null);
\set ON_ERROR_STOP 0
select join_waitlist('fu-salon', null, 'Bad Email', '07700 900609', 'Any time', 'not-an-email');
\set ON_ERROR_STOP 1
select 'anon reads waitlist (expect 0): ' || count(*) from waitlist;
reset role;
select 'waitlist rows (expect 5): ' || count(*) || ', amy email ' || max(email) filter (where phone like '%601') from waitlist where stylist_id = :'fsid';

select upsert_client(:'fsid', 'Gap Maker', '07700 900610', 'gap@example.com', '', 'test') as gapc \gset
insert into bookings (stylist_id, client_id, service_id, service_name, day, start_min, end_min)
values (:'fsid', :'gapc', :'cut', 'Cut & blow-dry', :'tue', 600, 660) returning id as gapb \gset
update bookings set status = 'cancelled' where id = :'gapb';
select 'gap queued: ' || count(*) from gap_alerts where stylist_id = :'fsid' and status = 'new';
select 'quiet hours 22:00 (expect 0): ' || count(*) from claim_gap_alerts(20, :'noon'::timestamptz + interval '10 hours');
select 'alerted: ' || string_agg(waitlist_name || ' [' || coalesce(service_name, '') || ']', ', ' order by waitlist_name) from claim_gap_alerts(20, :'noon');
select 'second run (expect 0): ' || count(*) from claim_gap_alerts(20, :'noon');
select 'gap marked: ' || status || ' ' || sent_count from gap_alerts where booking_id = :'gapb';
-- a gap that was re-booked before the alert went out is skipped
insert into bookings (stylist_id, client_id, service_name, day, start_min, end_min) values (:'fsid', :'gapc', 'Late', :'tue', 840, 900) returning id as gapb2 \gset
update bookings set status = 'cancelled' where id = :'gapb2';
insert into bookings (stylist_id, client_id, service_name, day, start_min, end_min) values (:'fsid', :'gapc', 'Filled', :'tue', 840, 900);
select 'refilled gap rows (expect 0): ' || count(*) from claim_gap_alerts(20, :'noon'::timestamptz + interval '1 hour');
select 'refilled gap status: ' || status from gap_alerts where booking_id = :'gapb2';
-- leave the waitlist from the email link
select token as amytok from waitlist where phone like '%601' \gset
set role anon;
select 'left: ' || leave_waitlist(:'amytok');
select 'left again (expect null): ' || coalesce(leave_waitlist(:'amytok'), 'null');
reset role;

-- ---------------- Rebook reminders ----------------
select upsert_client(:'fsid', 'Rita Rebook', '07700 900620', 'rita@example.com', '', 'test') as rita \gset
select upsert_client(:'fsid', 'Ben Back', '07700 900621', 'ben@example.com', '', 'test') as ben \gset
select upsert_client(:'fsid', 'Olly Optout', '07700 900622', 'olly@example.com', '', 'test') as olly \gset
select upsert_client(:'fsid', 'Old Timer', '07700 900623', 'old@example.com', '', 'test') as oldc \gset
insert into bookings (stylist_id, client_id, service_id, service_name, day, start_min, end_min, status, created_at) values
  (:'fsid', :'rita', :'cut', 'Cut & blow-dry', :'today'::date - 42, 600, 660, 'done', now() - interval '50 days'),
  (:'fsid', :'rita', :'blow', 'Blow-dry', :'today'::date - 42, 660, 705, 'booked', now() - interval '50 days'),  -- same visit, one email only
  (:'fsid', :'ben', :'cut', 'Cut & blow-dry', :'today'::date - 43, 600, 660, 'done', now() - interval '50 days'),
  (:'fsid', :'ben', :'cut', 'Cut & blow-dry', :'today'::date + 5, 600, 660, 'booked', now() - interval '2 days'),  -- already rebooked
  (:'fsid', :'olly', :'cut', 'Cut & blow-dry', :'today'::date - 42, 600, 660, 'done', now() - interval '50 days'),
  (:'fsid', :'oldc', :'cut', 'Cut & blow-dry', :'today'::date - 120, 600, 660, 'done', now() - interval '130 days');  -- long ago: never emailed
update clients set rebook_optout = true where id = :'olly';
select 'rebook quiet 8pm (expect 0): ' || count(*) from claim_rebook_reminders(50, :'noon'::timestamptz + interval '8 hours');
select 'rebook sent: ' || string_agg(client_name || ' ' || service_name || ' ' || weeks || 'w', ', ') from claim_rebook_reminders(50, :'noon');
select 'rebook second run (expect 0): ' || count(*) from claim_rebook_reminders(50, :'noon');
select 'rita bookings marked: ' || count(*) from bookings where client_id = :'rita' and rebook_sent_at is not null;
select token as ritatok from clients where id = :'rita' \gset
set role anon;
select 'stop rebook: ' || stop_rebook(:'ritatok');
reset role;
select 'rita opted out: ' || rebook_optout from clients where id = :'rita';

-- ---------------- Reviews ----------------
select upsert_client(:'fsid', 'Rae View-Smith', '07700 900630', 'rae@example.com', '', 'test') as rae \gset
select upsert_client(:'fsid', 'Nora Noemail', '07700 900631', '', '', 'test') as nora \gset
insert into bookings (stylist_id, client_id, service_id, service_name, day, start_min, end_min, status) values
  (:'fsid', :'rae', :'cut', 'Cut & blow-dry', :'today', 480, 540, 'booked') returning manage_token as raetok \gset
insert into bookings (stylist_id, client_id, service_id, service_name, day, start_min, end_min, status) values
  (:'fsid', :'nora', :'cut', 'Cut & blow-dry', :'today', 420, 480, 'done');
insert into bookings (stylist_id, client_id, service_id, service_name, day, start_min, end_min, status) values
  (:'fsid', :'rae', :'cut', 'Cut & blow-dry', :'today'::date + 7, 600, 660, 'booked') returning manage_token as futtok \gset
insert into bookings (stylist_id, client_id, service_id, service_name, day, start_min, end_min, status) values
  (:'fsid', :'rae', :'cut', 'Cut & blow-dry', :'today'::date - 1, 600, 660, 'noshow') returning manage_token as nstok \gset
select 'review too soon 09:30 (expect 0): ' || count(*) from claim_review_requests(50, :'noon'::timestamptz - interval '150 minutes');
select 'review requests: ' || string_agg(client_name || ' ' || service_name, ', ') from claim_review_requests(50, :'noon');
select 'review second run (expect 0): ' || count(*) from claim_review_requests(50, :'noon');
set role anon;
select 'review page: ' || business_name || ' ' || client_first || ' can=' || can_review from get_review(:'raetok');
select 'future visit: can=' || can_review || ' ' || reason from get_review(:'futtok');
select 'no-show: can=' || can_review || ' ' || reason from get_review(:'nstok');
\set ON_ERROR_STOP 0
select submit_review(:'futtok', 5, 'Before it happened');
select submit_review(:'nstok', 1, 'Never came');
select submit_review(:'raetok', 6, 'Too many stars');
insert into reviews (stylist_id, rating, body) values (:'fsid', 5, 'Fake');
\set ON_ERROR_STOP 1
select 'submitted: ' || submit_review(:'raetok', 4, 'Lovely cut, really listened.');
select 'edited: ' || submit_review(:'raetok', 5, 'Lovely cut, really listened. Back in 6 weeks!');
select 'public: ' || string_agg(rating || ' ' || author || ' ' || body, ' | ') from public_reviews('fu-salon');
select 'stats: ' || n || ' avg ' || average from review_stats('fu-salon');
reset role;
-- the stylist can hide with a reason, but can't change what the client wrote
set request.jwt.claim.sub = '2f2f2f2f-0000-4000-8000-000000000009';
set request.jwt.claim.email = 'fu@example.com';
set role authenticated;
select 'stylist sees: ' || count(*) from reviews;
\set ON_ERROR_STOP 0
update reviews set rating = 1;
update reviews set hidden = true;
\set ON_ERROR_STOP 1
update reviews set hidden = true, hidden_reason = 'abusive';
reset role;
set request.jwt.claim.sub = '';
set request.jwt.claim.email = '';
select 'after hide: rating ' || rating || ' hidden ' || hidden from reviews where stylist_id = :'fsid';
set role anon;
select 'public after hide (expect 0): ' || count(*) from public_reviews('fu-salon');
reset role;
update stylists set reviews_on = false where id = :'fsid';
update reviews set hidden = false, hidden_reason = '' where stylist_id = :'fsid';
select 'reviews off hides them (expect 0): ' || n from review_stats('fu-salon');
-- opted-out clients aren't asked for reviews either
select upsert_client(:'fsid', 'Opt Out Review', '07700 900640', 'oor@example.com', '', 'test') as oor \gset
update clients set rebook_optout = true where id = :'oor';
insert into bookings (stylist_id, client_id, service_id, service_name, day, start_min, end_min, status) values (:'fsid', :'oor', :'cut', 'Cut & blow-dry', :'today', 420, 480, 'done');
update stylists set reviews_on = true where id = :'fsid';
select 'opted out review requests (expect 0): ' || count(*) from claim_review_requests(50, :'noon');
