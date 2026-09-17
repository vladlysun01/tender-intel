-- ==========================================================================
-- Prozorro.Продажі (Prozorro.Sale) — окреме публічне джерело даних, не
-- тендери: аукціони приватизації, оренди землі, продажу майна банкрутів
-- тощо. Досліджено 2026-09-17: публічний API без авторизації,
-- https://procedure.prozorro.sale/api/search/procedures/byDateModified/
-- {дата} — та сама changelog-пагінація, що й основний Prozorro, але
-- ОДНИМ запитом віддає вже ПОВНИЙ запис (без окремого запиту деталей).
--
-- СВІДОМО: одразу REVOKE ALL + GRANT SELECT на anon/authenticated —
-- урок з buyers/tenders/companies (2026-09-14/17): Supabase має
-- "Automatically expose new tables" увімкненим за замовчуванням, нова
-- таблиця могла б так само отримати повний CRUD-доступ з публічного
-- ключа, якщо не зафіксувати це явно одразу.
-- ==========================================================================
create table if not exists public.sale_lots (
  id text primary key, -- внутрішній _id з Prozorro.Sale
  auction_id text, -- людський ідентифікатор (напр. SPD001-UA-20260825-54767)
  title text not null,
  description text,
  selling_method text, -- smallPrivatization-dutch | landRental-english | bankruptcy-* тощо
  status text,
  value_amount numeric,
  currency text default 'UAH',
  seller_name text,
  seller_edrpou text,
  region text,
  locality text,
  street_address text,
  tender_period_end timestamptz, -- дедлайн подачі заявки на участь
  auction_start timestamptz,
  date_published timestamptz,
  date_modified timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_sale_lots_region on public.sale_lots (region);
create index if not exists idx_sale_lots_selling_method on public.sale_lots (selling_method);
create index if not exists idx_sale_lots_status on public.sale_lots (status);
create index if not exists idx_sale_lots_date_modified on public.sale_lots (date_modified);

revoke all on public.sale_lots from anon, authenticated;
grant select on public.sale_lots to anon, authenticated;

NOTIFY pgrst, 'reload schema';
