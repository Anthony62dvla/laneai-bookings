# Lane AI Bookings

Booking pages and a dashboard for independent hairstylists. Clients book from a link in the stylist's Instagram bio with no app or account. Stylists get a calendar, client cards (allergies, notes, colour formulas), a waitlist and wedding requests. Lane AI admins create stylist accounts and set their plan.

- **App:** React (Vite), served by a small Node server (`server/server.mjs`) in one Docker container.
- **Database and logins:** Supabase (Postgres with row-level security, email magic-link login).
- **Emails and reminders (optional):** SMTP (e.g. Hostinger) or Resend for email; Twilio for text and WhatsApp reminders.

## Routes

| Path | Who | What |
| --- | --- | --- |
| `/{slug}` | Clients | Booking page, e.g. `/emvee` |
| `/b/{token}` | Clients | View or cancel a booking (link in their confirmation) |
| `/login` | Stylists, admins | Email login link |
| `/studio` | Stylists | Dashboard |
| `/admin` | Admins | Create stylist accounts, set plans |

## 1. Set up Supabase (once)

1. Create a project at supabase.com (region: London).
2. **SQL Editor → New query**: paste `supabase/migrations/001_init.sql` and run it.
3. Make yourself an admin (same SQL editor):
   ```sql
   insert into app_admins (email) values ('you@yourdomain.com');
   ```
4. Add the first stylist: open `supabase/seed_emvee.sql`, replace `MEGGI_EMAIL` with Meggi's login email, and run it. (Or create stylists from `/admin` once the app is running.)
5. **Authentication → URL Configuration**: set **Site URL** to your app address (e.g. `https://book.laneai.app`) and add `https://book.laneai.app/**` to **Redirect URLs**.
6. **Project Settings → API**: copy the Project URL, the `anon` key and the `service_role` key for step 2.

## 2. Deploy on Coolify

1. **New Resource → Application**, choose this GitHub repository, branch `main`.
2. **Build pack: Dockerfile**. Port **3000**. Health check path `/healthz`.
3. **Environment variables** (see `.env.example`):
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (secret; only the server uses it, for emails)
   - `PUBLIC_URL`, e.g. `https://book.laneai.app`
   - Optional: `EMAIL_FROM` plus `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` (or `RESEND_API_KEY`) for booking emails and email reminders
   - Optional: `TWILIO_*` for text and WhatsApp reminders (see below)
4. Set your domain, deploy, then open `/login` and sign in with your admin email.

Config is read at runtime from `/config.js`, so changing an environment variable only needs a restart, not a rebuild.

## Automatic reminders

Run `supabase/migrations/002_reminders.sql` once in the Supabase SQL editor, then redeploy.

Every 5 minutes the server sends reminders for bookings that are due (default 1 day before; each stylist can change this or switch reminders off under **Services & hours → Automatic reminders**). It uses WhatsApp if set up, otherwise a text, otherwise email. Nothing is sent between 9pm and 8am UK time, or for bookings made after the reminder time had passed. Each booking gets one reminder; moving it to a new time sends a fresh one.

Texts and WhatsApp messages count toward the plan's monthly allowance (Founding and Solo 300, Studio 1,000, Paused 0). Emails are free. Once the allowance is used, clients with an email address get an email instead. Every attempt is logged in `reminder_log`. `GET /api/reminders/status` shows which channels are switched on (no secrets).

WhatsApp needs a Twilio WhatsApp sender and an approved Content Template with five variables, for example:

> Hi {{1}}, this is a reminder of your {{3}} appointment with {{2}} {{4}}. To view or change your booking: {{5}}

`{{4}}` is filled with text such as "tomorrow (Wed 3 Dec) at 10:00".

## Plans

`founding_free`, `solo`, `studio`, `paused`. Only admins can change a plan, the booking link or the login email (enforced in the database). Untick **Live** in `/admin` to take a booking page offline.

## Local development

```bash
npm install
npm run build && SUPABASE_URL=... SUPABASE_ANON_KEY=... npm start   # http://localhost:3000
```

Database tests (needs a local Postgres): `PGHOST=... PGPORT=... PGUSER=postgres npm run test:db`

## Not built yet

- Card deposits (Stripe Connect, paid straight to the stylist)
- Photo uploads from the dashboard (gallery images currently live in `public/stylists/{slug}/`)
