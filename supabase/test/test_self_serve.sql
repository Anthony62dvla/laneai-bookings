\set ON_ERROR_STOP 1
-- Runs after test.sql (Meggi's page is "emvee" in the test seed). Renames it to "meggi" like production, then re-runs 005.
update stylists set slug = 'meggi' where slug = 'emvee';
\i supabase/migrations/005_self_serve.sql
select 'meggi kept: ' || slug || ' + ' || site_slug || ', ' || headline || ', icon ' || icon_url from stylists where owner_email = 'meggi@example.com';
select 'emvee branding: ' || headline || ' / ' || accent || ' / ' || highlight || ' / ' || left(bio, 20) from stylists where slug = 'meggi';
select 'resolve emvee: ' || slug || ' ' || kind from resolve_link('emvee');
select 'resolve meggi: ' || slug || ' ' || kind from resolve_link('MEGGI');

-- a brand new stylist signs up
insert into auth.users (id, email) values ('33333333-3333-3333-3333-333333333333', 'sharon@example.com');
set role anon;
select 'anon: emvee available (expect f): ' || link_available('emvee');
select 'anon: studio available (expect f): ' || link_available('studio');
select 'anon: hair-by-sharon available (expect t): ' || link_available('hair-by-sharon');
\set ON_ERROR_STOP 0
select create_my_stylist('x-anon', 'Anon', 'Anon');
\set ON_ERROR_STOP 1
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', false), set_config('request.jwt.claim.email', 'sharon@example.com', false);
\set ON_ERROR_STOP 0
select create_my_stylist('emvee', 'Sharon Hair', 'Sharon');
select create_my_stylist('admin', 'Sharon Hair', 'Sharon');
\set ON_ERROR_STOP 1
select 'created: ' || create_my_stylist('Hair-By-Sharon', 'Sharon Hair Co', 'Sharon', 'Hair by Sharon');
select 'second call returns same page: ' || create_my_stylist('another', 'X', 'Y');
select 'sharon pages (expect 1): ' || count(*) from stylists where owner = auth.uid();
select 'starter services: ' || count(*) from services s join stylists t on t.id = s.stylist_id where t.slug = 'hair-by-sharon';
select 'plan: ' || plan || ' until +90: ' || (plan_until = current_date + 90) || ' self ' || self_signup from stylists where slug = 'hair-by-sharon';
-- edits own page
update stylists set headline = 'Hair by Shaz', accent = '#336699', site_slug = 'sharon-salon' where owner = auth.uid();
select 'edited: ' || headline || ' ' || accent || ' ' || site_slug from stylists where owner = auth.uid();
\set ON_ERROR_STOP 0
update stylists set site_slug = 'emvee' where owner = auth.uid();
update stylists set accent = 'red' where owner = auth.uid();
update stylists set plan = 'studio' where owner = auth.uid();
update stylists set slug = 'shaz' where owner = auth.uid();
select change_my_link('meggi');
select change_my_link('bad link!');
\set ON_ERROR_STOP 1
select 'changed link: ' || change_my_link('shaz');
select 'old link forwards: ' || slug || ' ' || kind from resolve_link('hair-by-sharon');
select 'own old link still free for her: ' || link_available('hair-by-sharon');
select 'can go back to old link: ' || change_my_link('hair-by-sharon');
select 'old slugs now: ' || array_to_string(old_slugs, ',') from stylists where owner = auth.uid();
-- media
select 'own media ok: ' || owns_media((select id::text from stylists where owner = auth.uid()) || '/logo.png');
select 'other media (expect f): ' || owns_media((select id::text from stylists where slug = 'meggi') || '/x.jpg');
select 'junk path (expect f): ' || owns_media('nope/x.jpg');
insert into storage.objects (bucket_id, name) values ('media', (select id::text from stylists where owner = auth.uid()) || '/a.jpg');
\set ON_ERROR_STOP 0
insert into storage.objects (bucket_id, name) values ('media', (select id::text from stylists where slug = 'meggi') || '/b.jpg');
update app_settings set signups_open = false;
\set ON_ERROR_STOP 1
select 'signups still open (not admin): ' || signups_open from app_settings;
reset role;
-- admin closes sign-ups
update app_settings set signups_open = false;
insert into auth.users (id, email) values ('44444444-4444-4444-4444-444444444444', 'late@example.com');
set role authenticated;
select set_config('request.jwt.claim.sub', '44444444-4444-4444-4444-444444444444', false), set_config('request.jwt.claim.email', 'late@example.com', false);
\set ON_ERROR_STOP 0
select create_my_stylist('late-one', 'Late', 'Late');
\set ON_ERROR_STOP 1
reset role;
set role anon;
select 'others cannot take her old link (expect f): ' || link_available('shaz');
reset role;
select 'bucket: ' || id || ' public ' || public from storage.buckets;
