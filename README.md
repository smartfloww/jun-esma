# Jun Esma Salon — website with online booking

The original static salon website (Home, Services, Our Work, Visit) plus:

- an online **Book Now** flow (services → date & time → details & payment),
- **HitPay** online payments (PHP 110 per booking: 100 deposit + 10 platform fee),
- a **Supabase** database for bookings and payments,
- a private **/admin** page for the owner (bookings, revenue + blocked dates).

Node.js + Express only. No other backend framework.

---

## 1. What changed on the website

The design, layout and styling of the existing pages are untouched.

- "Visit" is now **"About Us"** — same design, same salon info and location content, only the name changed (menu, links, page title). Old `/visit` and `/visit.html` links redirect to the new About page.
- The menu's "Book by message" button is now a **"Book now"** button linking to the booking page. The mobile "Book by Messenger" bar also points to the booking page.
- New pages (same design system, same fonts and colors, mobile-friendly):
  - `/book` — the three-step booking flow,
  - `/booking-confirmation` — the page HitPay returns the customer to,
  - `/admin` — redirects to the private Bookings page,
  - `/admin/bookings`, `/admin/revenue`, and `/admin/blocked-dates` — the private owner workspace (not in any public menu).
- **Bridal Make Over** and **Groom Make Over** keep their "Message for inquiry" Messenger buttons and are deliberately NOT part of the booking system.

## 2. Booking rules (all live on the server)

- One booking = one appointment. Total time is the **sum** of the durations of all services in the booking (linear).
- No service-type or quantity limit per booking. All selected services are added together, and the total duration must fit within the salon's opening hours and end by **19:00**.
- Start times every **30 minutes**, from **9:00** to **19:00**. Every appointment must **end by 19:00**.
- Open **Tuesday to Sunday**; **Monday closed**; past dates and already-passed times cannot be picked. All times are Philippines time (UTC+8) — dates and times are stored and handled as plain strings, no timezone conversions anywhere.
- Maximum **7 appointments overlapping** at the same time (checked over 30-minute blocks — a checking tool inside the server only) and maximum **20 appointments per day**.
- Dates in the `blocked_dates` table are unavailable for new bookings. Blocking a date does not alter existing bookings or payments. Availability and booking requests both check the table; simultaneous admin blocking and booking is not serialized at the database level.
- What counts toward capacity: pending (inside its hold), paid, completed. Failed and cancelled never count.
- The server re-checks every rule at the Pay moment. If the slot was just taken, the customer sees "Sorry, this time was just booked. Please try another time." with a link back to pick another time. If HitPay payment creation fails, the held slot is released immediately.

## 3. Payment (HitPay)

- The customer pays **PHP 110** in one payment: a **PHP 100 deposit** (deducted from the final bill at the salon) plus a **PHP 10 platform fee** (kept by the owner for website costs).
- The server creates the payment request (`POST /v1/payment-requests`, header `X-BUSINESS-API-KEY`) and redirects the customer to the HitPay hosted checkout.
- After payment, the customer is sent back to the site's confirmation page, which shows the real status (paid / pending / failed) as confirmed by the webhook or the one-time API status check — never by the redirect alone.
- Webhook route: `POST /hitpay-webhook`. The `Hitpay-Signature` header is HMAC-SHA256 over the raw request body, keyed with the webhook salt, verified with a constant-time comparison before anything is trusted. `payment_request.completed` marks the booking paid (and records the payment once); `payment_request.failed` marks it failed forever and frees the slot. Receiving the same webhook twice is harmless.
- Pending bookings hold their slot for **10 minutes**. A sweep runs about every minute; for each expired pending it asks HitPay **once** for the real status: paid → "paid", otherwise → "failed" forever.
- No refunds on the website. The owner refunds manually in the HitPay dashboard if ever needed.

## 4. Sandbox / real money

Switch by changing environment variables only — nothing is hardcoded:

| Variable | Sandbox | Production |
| --- | --- | --- |
| `HITPAY_BASE_URL` | `https://api.sandbox.hit-pay.com` | `https://api.hit-pay.com` |
| `HITPAY_API_KEY` | sandbox key | live key |
| `HITPAY_WEBHOOK_SALT` | sandbox webhook salt | live webhook salt |

## 5. Setup, step by step

1. **Supabase database**
   - Open your Supabase project → SQL Editor → paste the whole of `sql/migration.sql` → Run. It creates the two tables (`bookings`, `payments`) with Row Level Security enabled from the first line, the admin access policies and indexes. Anonymous visitors have no access; only the logged-in admin can read.
   - The Blocked Dates feature also expects the `public.blocked_dates` table and policies created by the Phase 1 SQL. The existing migration file is not changed by the feature.
   - Create your admin login: Supabase dashboard → Authentication → Users → *Add user* → email + password. Any user created there can log in to `/admin`. There is no signup anywhere on the website.
2. **HitPay**
   - In the HitPay dashboard get your API key (Developers → API Keys).
   - Create the webhook yourself: Developers → Webhook Endpoints → New Webhook → URL `https://<your-domain>/hitpay-webhook` → subscribe to `payment_request.completed` and `payment_request.failed` → copy the webhook salt.
   - Start in sandbox first (see table above), then switch the three `HITPAY_*` variables to production when ready.
3. **Environment variables** — copy `.env.example` to `.env` (or set them in Railway → Variables):
   - `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` (server only, never in browser code), `SUPABASE_ANON_KEY`, `HITPAY_API_KEY`, `HITPAY_WEBHOOK_SALT`, `HITPAY_BASE_URL`, `BASE_URL` (your public site domain), `PORT`.
4. **Run locally if you want** (optional): `npm install` then `npm start`.
5. **GitHub + Railway**
   - Push the whole project to a GitHub repo.
   - On Railway: New Project → Deploy from GitHub repo → add the same variables under Variables. Railway runs `npm start` and injects `PORT` automatically.
   - Add your Railway public domain to `BASE_URL` and as the webhook URL in HitPay.

## 6. Changing numbers later

Every changeable number lives in ONE file: `src/config.js` — deposit (100), platform fee (10), max 7 parallel, max 20 per day, 30-minute steps, 9:00–19:00 hours, Monday closed, 10-minute pending hold, and the final service list with its exact prices and durations. Change the value there and restart; nothing else needs touching.

## 7. Project layout

```
public/            the website (original design untouched)
  index.html, services.html, work.html, about.html (was visit.html)
  book.html        /book booking flow
  booking-confirmation.html
  admin/index.html private /admin page
  css/, js/, imgs/, favicon.svg
src/
  server.js        Express server: static site + routes + webhook + sweep
  config.js        ALL changeable numbers + final service list
  routes.js        booking API (services, availability, booking, status)
  adminRoutes.js   admin API (bookings, revenue, blocked dates, actions)
  webhook.js       HitPay webhook receiver with signature check
  availability.js  capacity rules (7 parallel, 20/day, blocks, hours)
  booking.js       cart validation, server-side totals
  hitpay.js        HitPay API client + signature verification
  pendingSweep.js  10-minute pending hold sweeper
  supabase.js      server-side database client (service key)
  env.js           environment variable reader
sql/migration.sql  the one SQL file to run in Supabase
.env.example       environment variable template (empty values only)
```

## 8. Admin and mobile smoke test

After starting the app with its Supabase environment configured:

1. Open `/admin`; verify it redirects to `/admin/bookings`.
2. Log in with the owner account. Verify **Paid** is selected by default and the paid bookings list appears.
3. Switch between **Pending**, **Paid**, and **Completed**, and between **Today**, **This Week**, and **This Month**. Verify the list updates without a full-page reload. Test **Cancel booking** and dismiss the confirmation to verify no change is made. Click **Mark completed** once and confirm the action cannot be submitted twice while it is processing.
4. Open `/admin/revenue` directly and through the Revenue navigation. Verify it loads, then test **Today**, **This Week**, and **This Month**. Compare **Service Revenue** against the sum of `total_price` for paid and completed bookings in the selected period; check total, completed, and cancelled booking counts. Confirm the chart shows a daily column for every date in the selected period, with completed, cancelled, and other bookings represented separately.
5. In browser responsive mode, set the public `/book` page to 375px wide. Select services, expand and collapse the sticky summary, move through date/time and details, and confirm the page has no horizontal scrolling and the price/time and Next action remain accessible.
6. On the booking page, expand a service category near the bottom of the viewport and choose a date. Confirm the opened services and available time slots are brought into view without unwanted jumps.
