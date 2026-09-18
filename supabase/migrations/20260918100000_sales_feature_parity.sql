-- ==========================================================================
-- Паритет фіч тендери↔продажі, за проханням користувача 2026-09-18:
-- досьє продавця/учасника, стеження за ЄДРПОУ, тренди по методу продажу,
-- радар переторгів (тут — повторних виставків з порівнянням ціни).
--
-- ВАЖЛИВО: sale_lots не має окремої нормалізованої таблиці "компаній" —
-- продавець/учасник лишаються сирими текстовими полями (seller_edrpou,
-- bidder_edrpou). Замість матеріалізованої таблиці — прямі агрегати по
-- ЄДРПОУ, так простіше й без окремого процесу синхронізації.
-- ==========================================================================

-- Список продавців (для /sales/companies) — той самий патерн, що
-- get_distinct_categories/get_distinct_selling_methods.
create or replace function get_distinct_sale_sellers(p_limit int default 200)
returns table (seller_edrpou text, seller_name text, lot_count bigint)
language sql stable as $$
  select seller_edrpou, max(seller_name) as seller_name, count(*)::bigint as lot_count
  from public.sale_lots
  where seller_edrpou is not null
  group by seller_edrpou
  order by lot_count desc
  limit p_limit
$$;
grant execute on function get_distinct_sale_sellers(int) to anon, authenticated;

-- Досьє за ЄДРПОУ — об'єднує дві ролі, які та сама юрособа може мати в
-- Prozorro.Продажі одночасно: продавець (виставляє лоти) і учасник
-- (робить ставки на чужі лоти).
create or replace function get_sale_entity_dossier(p_edrpou text)
returns table (
  entity_name text,
  as_seller_lot_count bigint,
  as_seller_total_value numeric,
  as_seller_top_method text,
  as_bidder_bid_count bigint,
  as_bidder_win_count bigint,
  as_bidder_win_value numeric
) language sql stable as $$
  with seller_lots as (
    select * from public.sale_lots where seller_edrpou = p_edrpou
  ),
  seller_method as (
    select selling_method, count(*) as c from seller_lots
    where selling_method is not null
    group by selling_method order by c desc limit 1
  ),
  bidder_rows as (
    select * from public.sale_lot_bids where bidder_edrpou = p_edrpou
  )
  select
    coalesce(
      (select seller_name from seller_lots where seller_name is not null limit 1),
      (select bidder_name from bidder_rows where bidder_name is not null limit 1)
    ),
    (select count(*) from seller_lots)::bigint,
    (select sum(value_amount) from seller_lots),
    (select selling_method from seller_method),
    (select count(*) from bidder_rows)::bigint,
    (select count(*) from bidder_rows where is_winner)::bigint,
    (select sum(bid_amount) from bidder_rows where is_winner)
$$;
grant execute on function get_sale_entity_dossier(text) to anon, authenticated;

-- Лоти, де ЄДРПОУ фігурує як продавець АБО учасник — список для сторінки
-- досьє (окремо від агрегату вище, бо потрібен сам список, не лише суми).
create or replace function get_sale_entity_lots(p_edrpou text, p_limit int default 100)
returns table (
  lot_id text,
  title text,
  role text, -- 'seller' | 'bidder'
  selling_method text,
  value_amount numeric,
  currency text,
  is_winner boolean,
  date_published timestamptz
) language sql stable as $$
  select id, title, 'seller', selling_method, value_amount, currency, null::boolean, date_published
  from public.sale_lots where seller_edrpou = p_edrpou
  union all
  select l.id, l.title, 'bidder', l.selling_method, b.bid_amount, l.currency, b.is_winner, l.date_published
  from public.sale_lot_bids b
  join public.sale_lots l on l.id = b.lot_id
  where b.bidder_edrpou = p_edrpou
  order by date_published desc nulls last
  limit p_limit
$$;
grant execute on function get_sale_entity_lots(text, int) to anon, authenticated;

-- Динаміка середньої ціни лотів по методу продажу, по місяцях — для
-- /sales/trends, той самий патерн, що get_category_price_trend.
create or replace function get_sale_method_trend(p_method text)
returns table (month date, avg_value numeric, lot_count bigint)
language sql stable as $$
  select
    date_trunc('month', date_published)::date as month,
    round(avg(value_amount), 0) as avg_value,
    count(*)::bigint as lot_count
  from public.sale_lots
  where selling_method = p_method
    and date_published is not null
    and value_amount is not null and value_amount > 0
  group by date_trunc('month', date_published)
  order by month
$$;
grant execute on function get_sale_method_trend(text) to anon, authenticated;

-- Радар переторгів: тут не "буйер+категорія давно не публікували", а
-- прямі ланцюжки повторних виставків (previous_auction_id) — з порівнянням
-- ціни, що для аукціонів майна змістовніший сигнал (актив не продався за
-- стару ціну → знизили → це саме те, що варто побачити).
create or replace function get_sale_recompete_radar(p_limit int default 30)
returns table (
  lot_id text,
  title text,
  selling_method text,
  region text,
  locality text,
  value_amount numeric,
  currency text,
  status text,
  date_published timestamptz,
  previous_lot_id text,
  previous_value_amount numeric,
  previous_status text,
  price_change_pct numeric
) language sql stable as $$
  select
    l.id, l.title, l.selling_method, l.region, l.locality, l.value_amount, l.currency, l.status, l.date_published,
    p.id, p.value_amount, p.status,
    round(case when p.value_amount > 0 and l.value_amount is not null
      then ((l.value_amount - p.value_amount) / p.value_amount) * 100 end, 1)
  from public.sale_lots l
  join public.sale_lots p on p.id = l.previous_auction_id
  where l.previous_auction_id is not null
  order by l.date_published desc nulls last
  limit p_limit
$$;
grant execute on function get_sale_recompete_radar(int) to anon, authenticated;

-- ==========================================================================
-- Стеження за продавцем/учасником — той самий принцип, що company_watches,
-- але за сирим ЄДРПОУ-рядком (немає нормалізованої таблиці компаній на
-- боці продажів). Одразу без RLS, чистий GRANT insert-only — за
-- [[tender-intel-rls-insert-bug]] FOR INSERT-політики в цьому проєкті
-- ненадійні.
-- ==========================================================================
create table if not exists public.sale_watches (
  id uuid primary key default gen_random_uuid(),
  edrpou text not null,
  entity_name text,
  email text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (edrpou, email)
);
create index if not exists idx_sale_watches_edrpou on public.sale_watches (edrpou);
create index if not exists idx_sale_watches_active on public.sale_watches (is_active);

alter table public.sale_watches disable row level security;
revoke all on public.sale_watches from anon, authenticated;
grant insert on public.sale_watches to anon, authenticated;

create table if not exists public.sale_watch_alert_log (
  id uuid primary key default gen_random_uuid(),
  watch_id uuid references public.sale_watches(id) on delete cascade,
  lot_id text references public.sale_lots(id) on delete cascade,
  sent_at timestamptz not null default now(),
  unique (watch_id, lot_id)
);
alter table public.sale_watch_alert_log disable row level security;
revoke all on public.sale_watch_alert_log from anon, authenticated;

-- ==========================================================================
-- AI-аналіз документів лота — той самий патерн, що tender_document_analysis.
-- ==========================================================================
create table if not exists public.sale_lot_document_analysis (
  id uuid primary key default gen_random_uuid(),
  lot_id text references public.sale_lots(id) on delete cascade,
  summary text,
  key_terms text,
  risks_notes text,
  documents_analyzed int not null default 0,
  raw_analysis jsonb,
  analyzed_at timestamptz not null default now(),
  unique (lot_id)
);
create index if not exists idx_sale_doc_analysis_lot on public.sale_lot_document_analysis (lot_id);

alter table public.sale_lot_document_analysis enable row level security;
create policy "public read sale doc analysis" on public.sale_lot_document_analysis for select using (true);
grant select on public.sale_lot_document_analysis to anon, authenticated;
-- insert/update лише через service role в API-роуті, публічного insert нема.

NOTIFY pgrst, 'reload schema';
