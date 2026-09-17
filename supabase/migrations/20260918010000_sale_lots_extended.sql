-- ==========================================================================
-- Розширення sale_lots — узгоджено з користувачем 2026-09-18:
-- 1) lat/lng для карти (геокодування адреси лота)
-- 2) area_m2/item_type — для майбутньої статистики "ціна за м²" (АІ
--    зможе на неї спиратись, коли накопичиться достатньо лотів)
-- 3) sale_lot_bids — ПОВНА історія торгу: усі учасники, їхні ставки,
--    переможець. Особисті дані учасників (адреса/email/телефон/ПІБ)
--    Prozorro.Sale САМ маскує зірочками в публічному API (перевірено
--    2026-09-18 на реальному записі) — залишається лише назва компанії
--    й ЄДРПОУ, тобто інституційні дані, як і в tender_bids.
-- 4) previous_auction_id — зв'язок з попереднім (невдалим) торгом того ж
--    лота, для "радара переторгів".
-- ==========================================================================

alter table public.sale_lots
  add column if not exists area_m2 numeric,
  add column if not exists item_type text, -- realEstate | vehicle | тощо (itemPropsType)
  add column if not exists previous_auction_id text,
  add column if not exists lat double precision,
  add column if not exists lng double precision,
  add column if not exists geocoded_at timestamptz; -- NULL = ще не пробували геокодувати

create index if not exists idx_sale_lots_previous_auction on public.sale_lots (previous_auction_id);
create index if not exists idx_sale_lots_geocoded on public.sale_lots (geocoded_at);

create table if not exists public.sale_lot_bids (
  id uuid primary key default gen_random_uuid(),
  lot_id text references public.sale_lots(id) on delete cascade,
  bidder_name text,
  bidder_edrpou text,
  bid_amount numeric,
  is_winner boolean not null default false,
  date_submitted timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_sale_lot_bids_lot on public.sale_lot_bids (lot_id);

-- Той самий принцип, що й sale_lots: тільки SELECT публічно, ніякого
-- запису з anon/authenticated (урок з 2026-09-14/17).
revoke all on public.sale_lot_bids from anon, authenticated;
grant select on public.sale_lot_bids to anon, authenticated;

NOTIFY pgrst, 'reload schema';
