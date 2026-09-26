-- ==========================================================================
-- ROADMAP-11: підготовка колонок під LiqPay — user_id подався на
-- відкриття додаткового рахунку в ПриватБанку 2026-09-26, реальні ключі
-- LiqPay ще не отримано, але схему готуємо наперед, щоб інтеграцію можна
-- було ввімкнути одразу, щойно з'являться LIQPAY_PUBLIC_KEY/
-- LIQPAY_PRIVATE_KEY.
--
-- НЕ чіпаємо жодного існуючого стовпця/поведінки WayForPay — лише
-- додаємо: provider (з дефолтом 'wayforpay', щоб усі наявні підписки
-- лишились коректно позначеними заднім числом) і liqpay_order_ref
-- (окремий від wayforpay_order_ref, бо LiqPay і WayForPay references
-- ніколи не мали б перетинатись, але тримати їх в одній колонці —
-- зайвий ризик плутанини при діагностиці).
-- ==========================================================================
alter table public.subscriptions
  add column if not exists provider text not null default 'wayforpay',
  add column if not exists liqpay_order_ref text;

create index if not exists idx_subscriptions_liqpay_order_ref on public.subscriptions (liqpay_order_ref);

NOTIFY pgrst, 'reload schema';
