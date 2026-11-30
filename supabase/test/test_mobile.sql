\set ON_ERROR_STOP 1
-- Runs after the other tests. Mobile visits (007): address required, travel area, travel time either side, privacy of the base.
select (current_date + ((4 - extract(dow from current_date)::int + 7) % 7) + 7) as thu \gset
select s.id as svc from services s join stylists t on t.id = s.stylist_id where t.slug = 'meggi' and s.name = 'Fringe trim' \gset
update stylists set visit_mode = 'mobile', travel_miles = 10, travel_mins = 30 where slug = 'meggi';
insert into stylist_base (stylist_id, postcode, lat, lng) select id, 'CF10 1AA', 51.4816, -3.1791 from stylists where slug = 'meggi';
set role anon;
select 'anon reads base (expect 0): ' || count(*) from stylist_base;
select 'travel ok nearby (expect t): ' || travel_ok('meggi', 51.50, -3.20);
select 'travel ok far (expect f): ' || travel_ok('meggi', 51.75, -2.20);
\set ON_ERROR_STOP 0
-- no address
select * from create_booking('meggi', :'svc', :'thu', 600, 'Mob One', '07700 900501');
-- outside the area
select * from create_booking('meggi', :'svc', :'thu', 600, 'Mob One', '07700 900501', p_address => '1 Far St', p_postcode => 'GL1 1AA', p_lat => 51.86, p_lng => -2.24);
\set ON_ERROR_STOP 1
select 'booked at home: ' || (booking_id is not null) from create_booking('meggi', :'svc', :'thu', 600, 'Mob One', '07700 900501',
  p_address => '12 Queen St, Cardiff', p_postcode => 'cf10 2bu', p_lat => 51.4826, p_lng => -3.1747);
select 'busy away: ' || bool_and(away) from public_busy('meggi', :'thu', :'thu');
select max(end_min) as e1 from public_busy('meggi', :'thu', :'thu') \gset
\set ON_ERROR_STOP 0
-- Fringe trim ends at 10:30 (or similar); starting right after it leaves no travel time
select * from create_booking('meggi', :'svc', :'thu',
  :e1 + 10, 'Mob Two', '07700 900502', p_address => '3 Bute St', p_postcode => 'CF10 5AA', p_lat => 51.47, p_lng => -3.17);
\set ON_ERROR_STOP 1
select 'after travel gap: ' || (booking_id is not null) from create_booking('meggi', :'svc', :'thu',
  :e1 + 30, 'Mob Two', '07700 900502', p_address => '3 Bute St', p_postcode => 'CF10 5AA', p_lat => 51.47, p_lng => -3.17);
select max(end_min) as e2 from public_busy('meggi', :'thu', :'thu') \gset
select manage_token as tok3 from create_booking('meggi', :'svc', :'thu' , :e2 + 60, 'Mob Three', '07700 900504', p_address => '9 Low St', p_postcode => 'CF11 1AA', p_lat => 51.48, p_lng => -3.19) \gset
select 'manage page shows address: ' || address || ' ' || at_client from get_booking(:'tok3');
reset role;
select 'booking row: ' || at_client || ' ' || postcode || ' ' || address from bookings where postcode = 'CF10 2BU';
select 'client address saved: ' || postcode from clients where phone = '07700 900501';
-- salon-only stylists are unchanged: address is ignored and no travel gap
update stylists set visit_mode = 'salon' where slug = 'meggi';
set role anon;
select 'salon booking: ' || (booking_id is not null) from create_booking('meggi', :'svc', :'thu' ,
  :e2 + 200, 'Salon Client', '07700 900503', p_address => 'ignored', p_postcode => 'X');
reset role;
select 'salon row at_client (expect f): ' || b.at_client || ' [' || b.address || ']' from bookings b join clients c on c.id = b.client_id where c.phone = '07700 900503';
-- the stylist can manage her own base
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false), set_config('request.jwt.claim.email', 'meggi@example.com', false);
update stylist_base set postcode = 'CF14 3AB';
select 'meggi sees own base: ' || postcode from stylist_base;
reset role;
