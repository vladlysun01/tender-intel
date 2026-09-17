-- ==========================================================================
-- Сповіщення про нові лоти Prozorro.Продажі — той самий патерн, що вже
-- перевірено для email_subscriptions/company_watches (миттєво/тижневий
-- дайджест + лог відправлених, щоб не дублювати листи).
--
-- ВАЖЛИВО: публічна форма підписки — insert-only для anon/authenticated.
-- За [[tender-intel-rls-insert-bug]] RLS "FOR INSERT"-політики в цьому
-- проєкті ненадійні — тому одразу без RLS, чистими GRANT/REVOKE, так само
-- як email_subscriptions/company_watches у 20260918030000.
-- ==========================================================================

create table if not exists public.sale_lot_subscriptions (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  selling_method text,
  region text,
  min_value numeric,
  max_value numeric,
  frequency text not null default 'instant' check (frequency in ('instant', 'weekly')),
  is_active boolean not null default true,
  last_digest_sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_sale_lot_subs_active on public.sale_lot_subscriptions (is_active);

create table if not exists public.sale_lot_alert_log (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid references public.sale_lot_subscriptions(id) on delete cascade,
  lot_id text references public.sale_lots(id) on delete cascade,
  sent_at timestamptz not null default now()
);

create index if not exists idx_sale_lot_alert_log_sub on public.sale_lot_alert_log (subscription_id, lot_id);

alter table public.sale_lot_subscriptions disable row level security;
revoke all on public.sale_lot_subscriptions from anon, authenticated;
grant insert on public.sale_lot_subscriptions to anon, authenticated;

alter table public.sale_lot_alert_log disable row level security;
revoke all on public.sale_lot_alert_log from anon, authenticated;

NOTIFY pgrst, 'reload schema';
