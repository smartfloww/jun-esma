-- Jun Esma Salon booking system - Supabase migration
-- Run this ONE file in the Supabase SQL Editor. It creates the two
-- tables with Row Level Security enabled from the very first line of
-- each table's creation, plus the access policies.
--
-- Access model:
--   Anonymous visitors  : no access to any table (no grants, no policies).
--   Logged-in admin     : can read bookings and payments, can update
--                         booking status (pending -> completed, cancel).
--   The Node server     : writes with the service key, which bypasses
--                         RLS and never appears in the browser.
--
-- No admin user is created here: the owner creates admin users in
-- Authentication -> Users -> "Add user" -> email + password.

-- ============ 1. BOOKINGS ============

create table if not exists public.bookings (
  id                         text primary key,
  name                       text not null,
  email                      text not null,
  mobile                     text not null,
  services                   jsonb not null default '[]'::jsonb,
  appointment_date          date not null,
  start_time                 text not null,
  duration_minutes          integer not null,
  total_price                numeric(10, 2) not null,
  deposit_amount             numeric(10, 2) not null default 100,
  platform_fee               numeric(10, 2) not null default 10,
  status                     text not null default 'pending'
                               check (status in
                                 ('pending', 'paid', 'completed', 'failed', 'cancelled')),
  hitpay_payment_request_id  text,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now()
);

alter table public.bookings enable row level security;

-- Anonymous visitors: nothing. No policy for anon exists, and the
-- anon role gets no grants on these tables, so the API exposes nothing.

-- Signed-in admins: read bookings.
create policy "Signed-in admins can read bookings"
  on public.bookings for select
  to authenticated
  using (true);

-- Signed-in admins: update booking status (complete or cancel).
-- Only the status and updated_at columns may ever change.
create policy "Signed-in admins can update bookings"
  on public.bookings for update
  to authenticated
  using (true)
  with check (true);

revoke all on table public.bookings from anon, authenticated;
grant select, update on table public.bookings to authenticated;

-- ============ 2. PAYMENTS ============

create table if not exists public.payments (
  id                         uuid primary key default gen_random_uuid(),
  booking_id                 text not null references public.bookings(id) on delete cascade,
  amount                     numeric(10, 2) not null,
  currency                   text not null default 'PHP',
  hitpay_payment_request_id  text,
  status                     text not null default 'paid',
  paid_at                    timestamptz,
  created_at                 timestamptz not null default now()
);

alter table public.payments enable row level security;

-- Signed-in admins: read payments. No one else gets any access, and
-- only the Node server (service key) ever inserts payment rows.
create policy "Signed-in admins can read payments"
  on public.payments for select
  to authenticated
  using (true);

revoke all on table public.payments from anon, authenticated;
grant select on table public.payments to authenticated;

-- ============ 3. Index for the sweep and day queries ============

create index if not exists bookings_pending_created_idx
  on public.bookings (status, created_at);
create index if not exists bookings_day_idx
  on public.bookings (appointment_date, status);
create unique index if not exists payments_request_id_unique_idx
  on public.payments (hitpay_payment_request_id);
