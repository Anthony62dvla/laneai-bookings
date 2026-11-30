# Lane AI Bookings

Booking pages and a dashboard for independent hairstylists, as a self-serve product: any stylist can sign up at `/signup` and brand their own pages. Clients book from a link in the stylist's Instagram bio with no app or account. Stylists get a calendar, client cards (allergies, notes, colour formulas), a waitlist, wedding requests, home visits with route planning (mobile stylists), deposits, payment recording, QR/NFC sharing and an AI writing helper. Stylist pages are built to be found on Google and AI search. The public sales page is at `/` (Solo £11.99/month, Founding 3 months free, Studio £39 coming soon). Lane AI admins create stylist accounts and set their plan.

- **App:** React (Vite), served by a small Node server (`server/server.mjs`) in one Docker container.
- **Database and logins:** Supabase (Postgres with row-level security, email magic-link login).
- **Emails and reminders (optional):** SMTP (e.g. Hostinger) or Resend for email; Twilio for text and WhatsApp reminders.

## Routes

| Path | Who | What |
| --- | --- | --- |
| `/{slug}` | Clients | Booking page, e.g. `/meggi` |
| `/{slug}/home` | Clients | Salon page (about, photos, services, hours) built from the stylist's settings |
| `/{site_slug}` | Clients | Optional short link for the salon page, e.g. `/emvee` |
| `/signup` | New stylists | Create a page: name, salon or brand name, booking link, email code |
| `/b/{token}` | Clients | View or cancel a booking (link in their confirmation) |
| `/login` | Stylists, admins | Email login link |
| `/studio` | Stylists | Dashboard |
| `/admin` | Admins | Create stylist accounts, set plans, open or close sign-ups |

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

## Card deposits (Stripe Connect)

Each stylist connects her **own** Stripe account (a Standard account, created from **Services & hours → Card deposits → Connect Stripe** in her dashboard). Deposits are charged directly on her account, so the money goes to her bank, she sees it in her own Stripe dashboard, and Lane AI takes no commission. Stripe's card fee comes out of the deposit.

How a booking works when the service has a deposit and the stylist's Stripe is ready:

1. `create_booking` saves it as `pending` and holds the time for 35 minutes.
2. The page asks the server (`/api/deposit/checkout`) for a Stripe Checkout page and sends the client there.
3. Stripe calls `/api/stripe/webhook` when it's paid. The booking becomes `booked`, `deposit_paid` is set and the confirmation emails go out.
4. If it isn't paid in time, the hold runs out and the slot is free again (`expired`).
5. If the client cancels inside the free-cancellation window, the deposit is refunded automatically. When the stylist cancels, she chooses refund or keep.

Setup:

1. Run `supabase/migrations/003_deposits.sql` in the Supabase SQL editor.
2. In Stripe, turn on **Connect** for the Lane AI account (platform), choosing the option where connected accounts use their own full Stripe dashboard.
3. **Developers → Webhooks → Add endpoint**: URL `https://YOUR-DOMAIN/api/stripe/webhook`, listen to **Events on Connected accounts**, events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, `account.updated`.
4. Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` in Coolify and redeploy.

Services without a deposit, and stylists who haven't connected Stripe, book exactly as before.

## Bank transfer deposits (no Stripe)

A stylist can choose **Bank transfer** instead of card in **Services & hours → Deposits**. She saves her account name, sort code and account number (or a PayPal.me/Monzo/SumUp link). These are stored in `stylist_payment_details`, which only she can read. Clients see them only on their own held booking.

1. `create_booking` saves the booking as `pending`, with `deposit_method = 'manual'`, and holds the time for `manual_hold_hours` (24 by default).
2. The client is taken to `/b/{token}`, which shows the bank details and a reference such as `EMVE 3F9A2C`. The same details are emailed to them.
3. The stylist taps **Deposit received** on the booking (`mark_deposit_received`), and the client gets their confirmation email.
4. If the deposit never arrives, the hold runs out and the slot is free again.
5. Refunds are sent by the stylist herself, who then taps **Deposit refunded**.

Setup: run `supabase/migrations/004_bank_transfer_deposits.sql`. There are no new environment variables.

## Plans

`founding_free`, `solo`, `studio`, `paused`. Only admins can change a plan, the booking link or the login email (enforced in the database). Untick **Live** in `/admin` to take a booking page offline.

## Local development

```bash
npm install
npm run build && SUPABASE_URL=... SUPABASE_ANON_KEY=... npm start   # http://localhost:3000
```

Database tests (needs a local Postgres): `PGHOST=... PGPORT=... PGUSER=postgres npm run test:db`

## Self-serve sign-up and "My page"

Run `supabase/migrations/005_self_serve.sql` once (steps below). It adds:

- **`/signup`**: a stylist types their first name, salon or brand name, a booking link and their email, then the code from the email. Their page is created on the plan in `app_settings` (Founding, free for 90 days by default) with the starter menu. One page per login. Close sign-ups any time from `/admin`.
- **Dashboard > My page**: salon or brand name, first name, page heading (e.g. "Hair by Sharon"), short intro, about text, salon page title, colour, logo (also turned into the phone app icon), up to 12 photos, booking link and an optional salon page link. Changing the booking link keeps the old one working (it forwards).
- **Salon page** for every stylist at `/{slug}/home`, plus their short link if they set one. Meggi's `/emvee` page is the same template, filled from her settings.
- Client emails are sent in the salon's name ("Emvee" <hello@…>) with replies going to the stylist, and show their logo.
- Photos and logos go in a public Supabase Storage bucket `media` (free plan: 1 GB, about 5,000 photos after the app shrinks them).

### How to run the update (once)

1. Go to https://supabase.com/dashboard and open the project.
2. In the left menu click **SQL Editor**, then **New query**.
3. Open `supabase/migrations/005_self_serve.sql` on GitHub, click **Copy raw file** (the copy icon above the code), and paste it into the editor.
4. Click **Run**. You should see "Success. No rows returned".
5. Check: in the left menu click **Storage**. There should be a bucket called **media**.

Run it **before** redeploying the app. (If the app is redeployed first, Meggi's pages still work but /emvee looks plainer, and My page and sign-up can't save until the update has run.)

## Not built yet

- Card deposits for wedding requests (the quote and deposit still go by WhatsApp)
- Salons with more than one stylist (one salon page, clients choose a stylist, one diary each)

## Install as an app (phones and computers)

The dashboard (`/studio`) shows an **Install app** button and banner, and booking pages show **Save … to your home screen**. Android and Windows/Mac Chrome or Edge get the browser's own Install window; iPhone shows click-by-click "Share → Add to Home Screen" steps. Everything is hidden once it's opened as an app.

- A stylist who installs from `/studio` gets "Lane AI" (opens their dashboard). A client who installs from `/meggi` or `/emvee` gets an app named after the salon that opens the booking page.
- Salon icon: made automatically from the logo the stylist uploads on **My page**. (Meggi's live in `public/stylists/emvee/`.) Without a logo the Lane AI icon is used.
- `public/sw.js` caches nothing except a small "You're offline" page, so a deploy is never stuck behind an old copy.

### One-time Supabase change: put the login code in the email

On iPhone, an app on the Home Screen can't receive the email login link (the link opens Safari instead). So the login screen also accepts the code from the email. The email needs to show that code:

1. Go to https://supabase.com/dashboard and open the project.
2. In the left menu click **Authentication**, then **Emails** (it may say **Email Templates**).
3. Click the **Magic Link** template.
4. In the **Message body** box, add this line just above the last line:
   `<p>Or type this code in the app: <strong>{{ .Token }}</strong></p>`
5. Click **Save**.
6. Do the same for the **Confirm signup** template (used the first time someone logs in).

### Staying logged in on the home-screen app

- Once a stylist has logged in inside the installed app, the app keeps her logged in (the login refreshes itself in the background). Opening the icon goes straight to her dashboard, even if the icon was saved from the login page.
- On iPhone, the home-screen app has its own storage, separate from Safari. Logging in through the email link (which opens Safari) does not log in the app. She logs in once inside the app with the code from the email, and then stays logged in.
- Check Supabase isn't logging people out: **Authentication** → **Sessions**. **Time-box user sessions** and **Inactivity timeout** should both be empty or `0` (never), and **Enforce single session per user** should be off.

## Found on Google and AI search (no setup)

Every stylist page is served with its own title, description, Instagram/WhatsApp link preview and schema.org `HairSalon` details (services and prices, hours, area, Instagram, a Book action), plus a plain-text copy of the page for AI search bots that don't run JavaScript (`server/seo.mjs`). The server also answers:

- `/robots.txt`: search engines and AI assistants welcome; dashboard, admin and booking-manage pages kept out.
- `/sitemap.xml`: every active stylist page, for Google Search Console.
- `/llms.txt`: a plain-text directory of stylists for AI assistants.

Test pages stay out of search: `SEO_HIDE` (comma-separated booking links, default `test-salon`). Page details are cached for 10 minutes.

## AI writing helper (optional)

"✨ Write it for me" buttons on **My page** (intro, About me, weddings), **Services & hours** (service descriptions) and **Share & Instagram** (caption writer). Uses Claude Haiku 5.5, well under 0.1p per use (`server/ai.mjs`).

- Off until `ANTHROPIC_API_KEY` is set in Coolify. The buttons only appear once it's on.
- Limits: `AI_USES_PER_STYLIST` a month each (default 30) and `AI_USES_TOTAL` a month for everyone together (default 5000). Counted in `ai_usage` (008).
- The real cap is the prepaid credit on the Anthropic account with auto-reload off: when it runs out the buttons say "resting" and nothing else is affected.
- Needs `supabase/migrations/008_ai.sql` (also adds service descriptions and the "Nearby" days for mobile stylists). Run it after 007.

## Mobile visits: "Nearby" days

When a client of a mobile stylist enters their postcode, days when the stylist already has a home visit within 3 miles are marked **Nearby** and picked first. `nearby_days()` returns dates only, never addresses or times.

## Waitlist alerts, rebook reminders and reviews

Needs `supabase/migrations/009_followups.sql` (run after 008). All three are email only, on by default, and each has a switch under **Services & hours → Bring clients back automatically**. They run in the same 5-minute loop as reminders (`server/followups.mjs`), so they need the email settings that reminders already use.

- **Waitlist alerts**: cancelling a booked appointment queues a `gap_alerts` row. Waitlist clients with an email whose service fits the freed time and whose preferred times match get a link straight to that time (`/{link}?day=&t=&svc=`). Whoever books first gets it. Sent 8am to 9pm; skipped if the time was rebooked or is now too soon.
- **Rebook reminders**: each service has **Rebook after** weeks (filled in from the name: cuts 6, roots 5, colour 8, balayage 12, fringe 4, extensions 8; blow-dries, bridal and treatments off). Only for visits whose rebook date fell in the last 2 weeks, only if the client hasn't booked again, at most one every 4 weeks. Sent 9am to 8pm.
- **Reviews**: asked 2 hours to 3 days after a finished visit, at most once every 60 days per client. Only the client's own booking link can leave one (`/b/{token}/review`), up to 90 days after the visit. Shown on the booking page, salon page and in the page's schema.org `aggregateRating`. Stylists can hide a review only with a reason (abusive, personal details, spam, not about a visit) and can never edit one. Optional Google review link: every reviewer is invited to post there too (shown regardless of rating, as Google requires).
- Every waitlist, rebook and review email has a one-tap stop link (`/b/stop/...`).
