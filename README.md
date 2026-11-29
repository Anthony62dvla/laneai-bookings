# Lane AI Bookings

Booking pages and a dashboard for independent hairstylists. Clients book from a link in the stylist's Instagram bio with no app or account. Stylists get a calendar, client cards (allergies, notes, colour formulas), a waitlist and wedding requests. Lane AI admins create stylist accounts and set their plan.

- **App:** React (Vite), served by a small Node server (`server/server.mjs`) in one Docker container.
- **Database and logins:** Supabase (Postgres with row-level security, email magic-link login).
- **Emails (optional):** Resend.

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
   - Optional: `RESEND_API_KEY`, `EMAIL_FROM` for booking emails
4. Set your domain, deploy, then open `/login` and sign in with your admin email.

Config is read at runtime from `/config.js`, so changing an environment variable only needs a restart, not a rebuild.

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

## Plans

`founding_free`, `solo`, `studio`, `paused`. Only admins can change a plan, the booking link or the login email (enforced in the database). Untick **Live** in `/admin` to take a booking page offline.

## Local development

```bash
npm install
npm run build && SUPABASE_URL=... SUPABASE_ANON_KEY=... npm start   # http://localhost:3000
```

Database tests (needs a local Postgres): `PGHOST=... PGPORT=... PGUSER=postgres npm run test:db`

## Not built yet

- Card deposits for wedding requests (the quote and deposit still go by WhatsApp)
- Automatic WhatsApp/SMS reminders (Twilio). For now the dashboard has one-tap WhatsApp buttons for reminders and waitlist offers.
- Photo uploads from the dashboard (gallery images currently live in `public/stylists/{slug}/`)
