-- Emvee (Meggi): first stylist. Run after 001_init.sql.
-- 1) Replace MEGGI_EMAIL below with the email Meggi will log in with.
-- 2) Run it in Supabase SQL Editor. Meggi then logs in at /login with that email.
-- Deposits are placeholders until Meggi confirms them; she can change them in her dashboard.

with s as (
  insert into stylists (slug, owner_email, business_name, stylist_name, tagline, instagram, area, logo_url, gallery, hours, lunch, cancel_hours, plan, plan_note)
  values ('emvee', 'MEGGI_EMAIL', 'Emvee', 'Meggi',
    'Colour, balayage, extensions, smoothing treatments and bridal hair.', '@meggihairsalon', '',
    '/stylists/emvee/logo.png',
    '[{"src":"/stylists/emvee/1.jpg","label":"Golden copper"},{"src":"/stylists/emvee/2.jpg","label":"Icy balayage"},{"src":"/stylists/emvee/3.jpg","label":"Honey balayage"},{"src":"/stylists/emvee/4.jpg","label":"Copper red"},{"src":"/stylists/emvee/5.jpg","label":"Ash blonde"},{"src":"/stylists/emvee/6.jpg","label":"Platinum bob"},{"src":"/stylists/emvee/7.jpg","label":"Bronde waves"},{"src":"/stylists/emvee/8.jpg","label":"Chocolate cherry"},{"src":"/stylists/emvee/9.jpg","label":"Magenta"}]',
    '{"0":null,"1":null,"2":["10:00","19:00"],"3":["10:00","14:00"],"4":["10:00","19:00"],"5":["10:00","19:00"],"6":["10:00","19:00"]}',
    null, 48, 'founding_free', 'First stylist, free founding account')
  returning id
)
insert into services (stylist_id, category, name, mins, price, price_to, deposit, colour, wedding, sort)
select s.id, v.* from s, (values
  ('Cut & finish', 'Wash, cut & blow-dry', 60, 45, null, 0, false, false, 0),
  ('Cut & finish', 'Restyle (big change)', 75, 60, null, 10, false, false, 10),
  ('Cut & finish', 'Fringe trim', 10, 10, null, 0, false, false, 20),
  ('Cut & finish', 'Blow-dry & style', 45, 30, null, 0, false, false, 30),
  ('Colour', 'Root colour', 90, 65, null, 15, true, false, 40),
  ('Colour', 'Full head colour', 120, 85, null, 20, true, false, 50),
  ('Colour', 'Balayage & toner', 210, 160, null, 30, true, false, 60),
  ('Colour', 'Toner & gloss', 45, 35, null, 0, false, false, 70),
  ('Colour', 'Consultation & patch test', 15, 0, null, 0, false, false, 80),
  ('Treatments', 'Bond repair treatment', 45, 35, null, 0, false, false, 90),
  ('Treatments', 'Silk press', 90, 60, null, 15, false, false, 100),
  ('Treatments', 'Nanoplastia treatment', 150, 120, null, 25, false, false, 110),
  ('Treatments', 'Keratin smoothing treatment', 120, 100, null, 20, false, false, 120),
  ('Treatments', 'Nanoplastia (long/thick hair)', 180, 180, 200, 30, false, false, 130),
  ('Treatments', 'Keratin treatment (long/thick hair)', 150, 150, null, 25, false, false, 140),
  ('Treatments', 'Head massage', 15, 15, null, 0, false, false, 150),
  ('Bridal & occasions', 'Bridal hair styling', 90, 100, null, 30, false, true, 160),
  ('Bridal & occasions', 'Bridal makeup', 90, 100, null, 30, false, true, 170),
  ('Bridal & occasions', 'Bridal hair & makeup package', 180, 180, null, 50, false, true, 180),
  ('Bridal & occasions', 'Bridesmaid hair', 60, 65, null, 20, false, true, 190),
  ('Bridal & occasions', 'Bridesmaid makeup', 60, 65, null, 20, false, true, 200),
  ('Bridal & occasions', 'Mother of the bride hair', 60, 60, null, 20, false, true, 210),
  ('Bridal & occasions', 'Mother of the bride makeup', 60, 60, null, 20, false, true, 220),
  ('Bridal & occasions', 'Wedding guest hair', 45, 50, null, 15, false, true, 230),
  ('Bridal & occasions', 'Wedding guest makeup', 60, 50, null, 15, false, true, 240),
  ('Bridal & occasions', 'Bridal trial: hair', 90, 70, null, 20, false, false, 250),
  ('Bridal & occasions', 'Bridal trial: makeup', 90, 70, null, 20, false, false, 260),
  ('Bridal & occasions', 'Bridal hair & makeup trial', 150, 120, null, 30, false, false, 270),
  ('Extensions', 'Tape extensions (application)', 90, 80, null, 20, false, false, 280),
  ('Extensions', 'Nano ring extensions (application)', 120, 120, null, 30, false, false, 290),
  ('Extensions', 'Micro ring extensions (application)', 120, 120, null, 30, false, false, 300),
  ('Extensions', 'Weave / LA weave', 120, 100, null, 25, false, false, 310),
  ('Extensions', 'Sew-in extensions', 120, 100, null, 25, false, false, 320),
  ('Extensions', 'Keratin bonds', 180, 150, null, 40, false, false, 330),
  ('Extensions', 'Extension maintenance / refit', 90, 80, null, 20, false, false, 340),
  ('Extensions', 'Extension move-up', 90, 80, null, 20, false, false, 350),
  ('Extensions', 'Extension wash, blow-dry & styling', 60, 45, null, 0, false, false, 360),
  ('Extension removal', 'Tape extension removal', 45, 40, null, 0, false, false, 370),
  ('Extension removal', 'Nano ring removal', 60, 50, null, 0, false, false, 380),
  ('Extension removal', 'Micro ring removal', 60, 50, null, 0, false, false, 390),
  ('Extension removal', 'Weave removal', 45, 40, null, 0, false, false, 400),
  ('Extension removal', 'Sew-in removal', 45, 40, null, 0, false, false, 410),
  ('Extension removal', 'Keratin bond removal', 90, 70, null, 0, false, false, 420),
  ('Extension removal', 'Removal & detangling', 75, 60, null, 0, false, false, 430),
  ('Extension extras', 'Extension consultation', 15, 0, null, 0, false, false, 440),
  ('Extension extras', 'Extension wash & preparation', 30, 25, null, 0, false, false, 450),
  ('Extension extras', 'Extension maintenance wash', 45, 35, null, 0, false, false, 460)
) as v(category, name, mins, price, price_to, deposit, colour, wedding, sort);
