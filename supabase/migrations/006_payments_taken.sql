-- 006: record how an appointment was paid on the day (tap-to-pay on the stylist's own phone app, cash or bank transfer).
-- Lane AI never handles this money: the stylist takes it with their own app (SumUp, Square, Tide, Revolut...) and taps "Paid" here.
-- Safe to run more than once.
alter table bookings add column if not exists paid_at timestamptz;
alter table bookings add column if not exists paid_method text;
alter table bookings add column if not exists paid_amount numeric(8,2);
alter table bookings drop constraint if exists bookings_paid_method_check;
alter table bookings add constraint bookings_paid_method_check check (paid_method is null or paid_method in ('card','cash','bank','other'));
alter table bookings drop constraint if exists bookings_paid_amount_check;
alter table bookings add constraint bookings_paid_amount_check check (paid_amount is null or paid_amount >= 0);
-- The stylist already updates their own bookings under "owner manages bookings" (001), so no new policy is needed.
