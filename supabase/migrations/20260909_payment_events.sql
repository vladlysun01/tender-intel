-- Журнал КОЖНОЇ спроби списання WayForPay (перший платіж і кожен
-- наступний регулярний за regularMode) — раніше вебхук лише оновлював
-- subscriptions.status/current_period_end, тому не було способу
-- дізнатись, скільки й коли реально надійшло за конкретний період
-- (потрібно для звітності ФОП).
create table if not exists public.payment_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  order_reference text not null,
  amount integer not null,
  currency text not null default 'UAH',
  transaction_status text not null, -- Approved | Declined | Expired | ...
  reason_code integer,
  reason text,
  raw_payload jsonb,
  created_at timestamptz not null default now()
);

create index if not exists payment_events_user_id_idx on public.payment_events (user_id);
create index if not exists payment_events_order_reference_idx on public.payment_events (order_reference);
create index if not exists payment_events_created_at_idx on public.payment_events (created_at);

alter table public.payment_events enable row level security;

create policy "Service role can manage payment_events"
  on public.payment_events for all
  to service_role
  using (true)
  with check (true);

create policy "Users can view own payment_events"
  on public.payment_events for select
  to authenticated
  using (auth.uid() = user_id);
