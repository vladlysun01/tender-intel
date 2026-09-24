-- Продовження фіксу "Досьє продавця" не завантажується (2026-09-25):
-- індекс на seller_edrpou (попередня міграція) не вирішив повністю —
-- з реальним p_limit=300, який шле сторінка, запит і далі впирається
-- в statement timeout PostgREST (~8с), бо GROUP BY по ВСІХ 128К рядках
-- sale_lots фундаментально важкий незалежно від індексу (агрегації
-- все одно треба відвідати кожен рядок). Правильне рішення — popередньо
-- порахована таблиця-зведення замість live-агрегації на кожен запит,
-- той самий підхід, що вже застосований для companies.total_bids/
-- total_wins у tender-intel.
create table if not exists public.sale_seller_stats (
  seller_edrpou text primary key,
  seller_name text,
  lot_count bigint not null,
  updated_at timestamptz not null default now()
);

create or replace function refresh_sale_seller_stats() returns void language sql as $$
  insert into public.sale_seller_stats (seller_edrpou, seller_name, lot_count, updated_at)
  select seller_edrpou, max(seller_name), count(*)::bigint, now()
  from public.sale_lots
  where seller_edrpou is not null
  group by seller_edrpou
  on conflict (seller_edrpou) do update set
    seller_name = excluded.seller_name,
    lot_count = excluded.lot_count,
    updated_at = excluded.updated_at;
$$;

-- Той самий контракт (сигнатура, назва), що й раніше — сторінка
-- /sales/companies не потребує жодних змін на боці клієнта.
create or replace function get_distinct_sale_sellers(p_limit int default 200)
returns table (seller_edrpou text, seller_name text, lot_count bigint)
language sql stable as $$
  select seller_edrpou, seller_name, lot_count
  from public.sale_seller_stats
  order by lot_count desc
  limit p_limit
$$;

grant execute on function get_distinct_sale_sellers(int) to anon, authenticated;
grant execute on function refresh_sale_seller_stats() to service_role;
grant select on public.sale_seller_stats to anon, authenticated;

alter table public.sale_seller_stats enable row level security;
create policy "sale_seller_stats public read" on public.sale_seller_stats for select using (true);

-- Заповнюємо одразу — інакше сторінка була б порожньою до першого
-- запуску sync-sale (refresh_sale_seller_stats() додано туди окремо).
select refresh_sale_seller_stats();

NOTIFY pgrst, 'reload schema';
