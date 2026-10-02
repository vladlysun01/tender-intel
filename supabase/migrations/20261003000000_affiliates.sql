-- ==========================================================================
-- Грошова партнерська (affiliate) програма — запит користувача 2026-10-02:
-- "знаходити посередників які будуть приводити клієнтів а я буду платити
-- їм". НЕ плутати з уже існуючою lib/referrals.ts — та програма дає ОБОМ
-- СТОРОНАМ безкоштовні дні Pro (peer-реферали, друг кличе друга). Ця —
-- окрема: зовнішні партнери (тендерні консультанти, автори курсів з
-- Prozorro, галузеві спільноти) отримують РЕАЛЬНІ ГРОШІ, % від оплат
-- приведених клієнтів, щомісяця, поки клієнт платить (recurring).
--
-- Свідомо окремі таблиці від user_profiles.referral_code/referred_by —
-- різна природа (одноразовий бонус vs щомісячна комісія з кожного
-- платежу), змішувати в одну модель було б заплутано.
-- ==========================================================================

create table if not exists affiliates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  code text not null unique,
  contact_email text,
  -- % від суми кожного платежу приведеного клієнта. 25 — трохи вище за
  -- головного конкурента (Vluchno рекламує 20% recurring), щоб було чим
  -- переманювати тих самих партнерів, поки вони ще нічим не зв'язані.
  commission_pct numeric not null default 25,
  -- Скільки МІСЯЦІВ оплат клієнта комісія нараховується. NULL = довічно
  -- (поки клієнт платить) — дефолт свідомо без обмеження, бо це SaaS із
  -- високою маржею (майже нульова гранична вартість клієнта), обмеження
  -- по часу можна додати вручну для конкретного партнера за домовленістю.
  commission_months int,
  active boolean not null default true,
  notes text,
  created_at timestamptz not null default now()
);

-- "Хто кого привів" — перша атрибуція виграє (unique на user_id), той
-- самий принцип, що й user_profiles.referred_by.
create table if not exists affiliate_attributions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  affiliate_id uuid not null references affiliates(id) on delete cascade,
  attributed_at timestamptz not null default now()
);

-- Нараховується на КОЖЕН успішний платіж (на відміну від referrals —
-- там один одноразовий бонус, тут recurring % з кожного місяця оплати).
-- unique(affiliate_id, order_reference) — ідемпотентність при ретраях
-- вебхука LiqPay/WayForPay.
create table if not exists affiliate_commissions (
  id uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null references affiliates(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  order_reference text not null,
  plan text,
  amount numeric not null,
  commission_amount numeric not null,
  status text not null default 'pending', -- pending | paid
  created_at timestamptz not null default now(),
  paid_at timestamptz,
  unique (affiliate_id, order_reference)
);

create index if not exists idx_affiliate_commissions_affiliate on affiliate_commissions (affiliate_id, status);

-- RLS увімкнено, ЖОДНОЇ policy — доступ лише через service role (вебхуки
-- й /api/admin/affiliates/*), той самий підхід, що й subscriptions/
-- payment_events. Публічний/авторизований клієнт не має читати чужі
-- комісії чи список партнерів напряму.
alter table affiliates enable row level security;
alter table affiliate_attributions enable row level security;
alter table affiliate_commissions enable row level security;

revoke all on affiliates from anon, authenticated;
revoke all on affiliate_attributions from anon, authenticated;
revoke all on affiliate_commissions from anon, authenticated;
