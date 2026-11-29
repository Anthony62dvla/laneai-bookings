-- Lane AI Bookings: self-serve sign-up, "My page" editor and salon landing pages for every stylist.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Safe to run again.

-- ---------------------------------------------------------------------------
-- 1) Page settings each stylist edits in their dashboard (My page tab)
-- ---------------------------------------------------------------------------
alter table stylists add column if not exists headline text not null default '';        -- e.g. "Hair by Sharon" (blank = "Hair by <first name>")
alter table stylists add column if not exists hero_title text not null default '';      -- big heading on the salon page, *word* = italic
alter table stylists add column if not exists bio text not null default '';             -- "About me" paragraph
alter table stylists add column if not exists work_title text not null default '';      -- heading above the photos
alter table stylists add column if not exists wedding_text text not null default '';    -- weddings section, shown only if they have wedding services
alter table stylists add column if not exists accent text not null default '#8c6446' check (accent ~ '^#[0-9a-fA-F]{6}$');
alter table stylists add column if not exists highlight text not null default '' check (highlight = '' or highlight ~ '^#[0-9a-fA-F]{6}$');  -- optional second colour, e.g. gold
alter table stylists add column if not exists about_title text not null default '';    -- blank = "Hi, I'm <first name>"
alter table stylists add column if not exists logo_dark_url text not null default '';   -- optional logo for dark mode
alter table stylists add column if not exists icon_url text not null default '';        -- square icon folder or file prefix, e.g. ".../icon" -> icon-180.png, icon-192.png, icon-512.png
alter table stylists add column if not exists site_slug text;                           -- optional second link for the salon page, e.g. /emvee
alter table stylists add column if not exists old_slugs text[] not null default '{}';   -- old booking links keep working
alter table stylists add column if not exists self_signup boolean not null default false;

-- Links that can never be a stylist's page because the app uses them.
create or replace function reserved_link(p text) returns boolean
language sql immutable as $$
  select lower(coalesce(p, '')) = any (array['login','logout','signup','join','studio','admin','b','api','assets','stylists','icons','media',
    'healthz','config','manifest','sw','offline','favicon','www','app','help','support','about','pricing','terms','privacy','lane','laneai'])
$$;

-- True if another stylist already uses this link as a booking link, salon page link or old link.
create or replace function link_taken(p text, p_except uuid default null) returns boolean
language sql stable security definer set search_path = public as $$
  select reserved_link(p) or exists (
    select 1 from stylists s where s.id is distinct from p_except
       and (s.slug = lower(p) or s.site_slug = lower(p) or lower(p) = any (s.old_slugs)))
$$;

create or replace function check_links() returns trigger
language plpgsql set search_path = public as $$
begin
  new.slug := lower(new.slug);
  if new.site_slug = '' then new.site_slug := null; end if;
  if new.site_slug is not null then
    new.site_slug := lower(new.site_slug);
    if new.site_slug !~ '^[a-z0-9][a-z0-9-]{1,40}$' then raise exception 'Links can only use letters, numbers and dashes.'; end if;
    if new.site_slug = new.slug then new.site_slug := null; end if;
  end if;
  if tg_op = 'INSERT' or new.slug is distinct from old.slug then
    if link_taken(new.slug, new.id) then raise exception 'That link is already taken. Please try another.'; end if;
  end if;
  if new.site_slug is not null and (tg_op = 'INSERT' or new.site_slug is distinct from old.site_slug) then
    if link_taken(new.site_slug, new.id) then raise exception 'That salon page link is already taken. Please try another.'; end if;
  end if;
  return new;
end $$;
drop trigger if exists stylists_check_links on stylists;
create trigger stylists_check_links before insert or update of slug, site_slug on stylists for each row execute function check_links();
create unique index if not exists stylists_site_slug on stylists(site_slug) where site_slug is not null;

-- ---------------------------------------------------------------------------
-- 2) Finding a page from any of its links
-- ---------------------------------------------------------------------------
-- kind = 'booking' (the booking link), 'site' (the salon page link) or 'moved' (an old booking link).
create or replace function resolve_link(p text)
returns table(slug text, kind text)
language sql stable security definer set search_path = public as $$
  select s.slug, case when s.slug = lower(p) then 'booking' when s.site_slug = lower(p) then 'site' else 'moved' end
    from stylists s
   where s.active and (s.slug = lower(p) or s.site_slug = lower(p) or lower(p) = any (s.old_slugs))
   order by (s.slug = lower(p)) desc, (s.site_slug = lower(p)) desc
   limit 1
$$;
grant execute on function resolve_link(text) to anon, authenticated;

create or replace function link_available(p text) returns boolean
language sql stable security definer set search_path = public as $$
  select lower(coalesce(p, '')) ~ '^[a-z0-9][a-z0-9-]{1,40}$' and not link_taken(p, (select id from stylists where owner = auth.uid() limit 1))
$$;
grant execute on function link_available(text) to anon, authenticated;

-- A stylist changes their own booking link. The old link keeps working and forwards to the new one.
create or replace function change_my_link(p_new text) returns text
language plpgsql security definer set search_path = public as $$
declare s stylists; n text := lower(trim(coalesce(p_new, '')));
begin
  select * into s from stylists where owner = auth.uid() limit 1;
  if not found then raise exception 'No booking page is linked to this login.'; end if;
  if n = s.slug then return n; end if;
  if n !~ '^[a-z0-9][a-z0-9-]{1,40}$' then raise exception 'Links can only use letters, numbers and dashes (3 to 41 characters).'; end if;
  if link_taken(n, s.id) then raise exception 'That link is already taken. Please try another.'; end if;
  update stylists set slug = n, old_slugs = array_remove(array_append(old_slugs, s.slug), n) where id = s.id;
  return n;
end $$;
revoke all on function change_my_link(text) from public, anon;
grant execute on function change_my_link(text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3) Starter menu and self-serve sign-up
-- ---------------------------------------------------------------------------
create or replace function add_starter_menu(p_stylist uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not owns_stylist(p_stylist) and current_user in ('anon', 'authenticated') then raise exception 'Not allowed.'; end if;
  insert into services (stylist_id, category, name, mins, price, colour, sort)
  select p_stylist, v.* from (values
    ('Cut & finish', 'Wash, cut & blow-dry', 60, 45, false, 0),
    ('Cut & finish', 'Blow-dry', 45, 30, false, 10),
    ('Cut & finish', 'Fringe trim', 10, 10, false, 20),
    ('Colour', 'Root colour', 90, 65, true, 30),
    ('Colour', 'Full head colour', 120, 85, true, 40),
    ('Colour', 'Balayage & toner', 210, 160, true, 50),
    ('Colour', 'Toner & gloss', 45, 35, true, 60),
    ('Treatments', 'Bond repair', 45, 35, false, 70)) as v(category, name, mins, price, colour, sort);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function add_starter_menu(uuid) from public, anon;
grant execute on function add_starter_menu(uuid) to authenticated;

-- Lane can close sign-ups at any time:  update app_settings set signups_open = false;
create table if not exists app_settings (
  id int primary key default 1 check (id = 1),
  signups_open boolean not null default true,
  signup_plan text not null default 'founding_free' check (signup_plan in ('founding_free','solo','studio','paused')),
  signup_free_days int not null default 90
);
insert into app_settings (id) values (1) on conflict do nothing;
alter table app_settings enable row level security;
drop policy if exists "everyone reads app settings" on app_settings;
create policy "everyone reads app settings" on app_settings for select using (true);
drop policy if exists "admin edits app settings" on app_settings;
create policy "admin edits app settings" on app_settings for update using (is_admin()) with check (is_admin());
grant select on app_settings to anon, authenticated;
grant update on app_settings to authenticated;

-- Called by /signup once the new stylist has confirmed their email. One page per login.
create or replace function create_my_stylist(p_slug text, p_business text, p_name text, p_headline text default '')
returns text language plpgsql security definer set search_path = public as $$
declare cfg app_settings; em text := lower(coalesce(auth.jwt() ->> 'email', '')); n text := lower(trim(coalesce(p_slug, ''))); sid uuid;
begin
  if auth.uid() is null or em = '' then raise exception 'Please log in first.'; end if;
  select slug into n from stylists where owner = auth.uid() or lower(owner_email) = em limit 1;
  if found then return n; end if;                                  -- already has a page: just go to it
  n := lower(trim(coalesce(p_slug, '')));
  select * into cfg from app_settings where id = 1;
  if not coalesce(cfg.signups_open, true) then raise exception 'Sign-ups are closed right now. Please contact Lane AI.'; end if;
  if coalesce(trim(p_business), '') = '' or coalesce(trim(p_name), '') = '' then raise exception 'Please add your name and your salon or brand name.'; end if;
  if n !~ '^[a-z0-9][a-z0-9-]{1,40}$' then raise exception 'Links can only use letters, numbers and dashes (3 to 41 characters).'; end if;
  if link_taken(n) then raise exception 'That link is already taken. Please try another.'; end if;
  insert into stylists (slug, owner, owner_email, business_name, stylist_name, headline, plan, plan_until, plan_note, self_signup)
  values (n, auth.uid(), em, left(trim(p_business), 80), left(trim(p_name), 60), left(trim(coalesce(p_headline, '')), 80),
          coalesce(cfg.signup_plan, 'founding_free'), current_date + coalesce(cfg.signup_free_days, 90), 'Signed up online', true)
  returning id into sid;
  perform add_starter_menu(sid);
  return n;
end $$;
revoke all on function create_my_stylist(text, text, text, text) from public, anon;
grant execute on function create_my_stylist(text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 4) Photo and logo uploads (Supabase Storage, free tier: 1 GB)
-- Files go in the public "media" bucket under <stylist id>/..., and only that stylist (or an admin) can add or delete them.
-- ---------------------------------------------------------------------------
create or replace function owns_media(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare sid uuid;
begin
  begin sid := split_part(p_name, '/', 1)::uuid; exception when others then return false; end;
  return owns_stylist(sid);
end $$;
grant execute on function owns_media(text) to authenticated;

do $$ begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('media', 'media', true, 5242880, array['image/jpeg','image/png','image/webp'])
    on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp'];
    execute 'drop policy if exists "stylists see own media" on storage.objects';
    execute 'create policy "stylists see own media" on storage.objects for select to authenticated using (bucket_id = ''media'' and public.owns_media(name))';
    execute 'drop policy if exists "stylists add own media" on storage.objects';
    execute 'create policy "stylists add own media" on storage.objects for insert to authenticated with check (bucket_id = ''media'' and public.owns_media(name))';
    execute 'drop policy if exists "stylists change own media" on storage.objects';
    execute 'create policy "stylists change own media" on storage.objects for update to authenticated using (bucket_id = ''media'' and public.owns_media(name))';
    execute 'drop policy if exists "stylists delete own media" on storage.objects';
    execute 'create policy "stylists delete own media" on storage.objects for delete to authenticated using (bucket_id = ''media'' and public.owns_media(name))';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 5) Keep Meggi's live pages exactly as they are: /meggi (booking) and /emvee (salon page)
-- ---------------------------------------------------------------------------
update stylists set
  site_slug = coalesce(site_slug, case when not link_taken('emvee', id) then 'emvee' end),
  headline = case when headline = '' then 'Hair by Meggi' else headline end,
  hero_title = case when hero_title = '' then 'Beauty, *defined.*' else hero_title end,
  work_title = case when work_title = '' then 'Colour that grows out beautifully' else work_title end,
  wedding_text = case when wedding_text = '' then 'Bridal hair and makeup for you, your bridesmaids and your mum, done at your venue or home. Early starts are no problem. Trials happen in the salon so we can get your look just right beforehand.' else wedding_text end,
  logo_dark_url = case when logo_dark_url = '' and logo_url = '/stylists/emvee/logo.png' then '/stylists/emvee/logo-dark.png' else logo_dark_url end,
  icon_url = case when icon_url = '' and logo_url like '/stylists/emvee/%' then '/stylists/emvee/icon' else icon_url end
where slug = 'meggi';

-- Emvee's new "Modern Vintage Hair" branding, approved by Lane on 29 Nov 2026. Applied once (only while the About text is
-- still empty), so later edits Meggi makes on My page are never overwritten if this file is run again.
update stylists set
  headline = 'Modern Vintage Hair',
  hero_title = 'Where vintage elegance meets *modern edge.*',
  about_title = 'About Emvee',
  bio = 'Emvee blends the glamour of classic hairdressing (sculpted waves, polished updos, bold colour) with today''s cuts, care and techniques. Whether it''s an everyday refresh or a wedding-morning look, we bring timeless style straight to you.',
  accent = '#1f4a3b',      -- deep green
  highlight = '#b08d57'    -- gold
where slug = 'meggi' and bio = '';
