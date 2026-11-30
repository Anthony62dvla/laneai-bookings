\set ON_ERROR_STOP 1
-- Runs after test_mobile.sql. 008: nearby days (dates only), service descriptions, AI usage limits.
select (current_date + ((4 - extract(dow from current_date)::int + 7) % 7) + 7) as thu \gset
set role anon;
select 'nearby day found (expect 1): ' || count(*) from nearby_days('meggi', 51.4830, -3.1750, current_date, current_date + 40) where day = :'thu';
select 'far away (expect 0): ' || count(*) from nearby_days('meggi', 51.86, -2.24, current_date, current_date + 40);
\set ON_ERROR_STOP 0
select 'anon reads usage (expect error)' from ai_usage;
select 'anon takes a use (expect error)', ai_take_use((select id from stylists where slug = 'meggi'), '2026-12', 3, 100);
\set ON_ERROR_STOP 1
reset role;
select id as sid from stylists where slug = 'meggi' \gset
select 'uses left: ' || string_agg(ai_take_use(:'sid', '2099-01', 3, 100)::text, ',') from generate_series(1, 4);
select 'total cap (expect -2): ' || ai_take_use(:'sid', '2099-02', 3, 0);
update services set description = 'A neat fringe tidy-up between cuts.' where name = 'Fringe trim';
\set ON_ERROR_STOP 0
update services set description = repeat('x', 301) where name = 'Fringe trim';
\set ON_ERROR_STOP 1
select 'description kept: ' || description from services where name = 'Fringe trim' limit 1;
