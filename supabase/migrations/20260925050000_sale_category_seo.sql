-- Лівер 7 з нічної сесії 25.09: SEO-двійник /category для розділу
-- Продажів (/sales-category/[метод]).
--
-- Перша версія цього фікса (функціональний індекс на
-- sale_method_category(selling_method)) досі не рятувала — PostgREST
-- продовжував таймаутити на великих категоріях (landArrested — 16 930
-- рядків, 3.5с; навіть "lease", 46 644 рядки, під 2с — надто близько до
-- ліміту, і REGEX-ланцюжок sale_method_category() перевіряється ЗАНОВО
-- для кожного рядка при "Bitmap Heap Scan ... Recheck Cond" — саме цей
-- recheck, не сам пошук по індексу, з'їдав час. Функціональний індекс
-- рятує lookup, але не рятує від повторного обчислення виразу на recheck.
--
-- Правильний фікс — GENERATED ALWAYS ... STORED: категорія рахується
-- ОДИН РАЗ (при вставці/зміні рядка), лежить у звичайній text-колонці,
-- звичайний (не функціональний) складений індекс дає впорядкований
-- Index Scan без жодного recheck і без пересчислення regex на читанні.
--
-- Друга пастка (знайдена тим самим стрес-тестом): навіть цей "правильний"
-- індекс планувальник ігнорував і йшов у Bitmap Heap Scan / Seq Scan —
-- бо запит просить "ORDER BY date_published DESC NULLS LAST", а btree
-- DESC-індекс за замовчуванням сортує NULLS FIRST. Розбіжність порядку
-- ламала саме ту оптимізацію "індекс уже відсортований — просто йди
-- зверху і зупинись на LIMIT", заради якої індекс і існує. Явний
-- "NULLS LAST" в індексі — і 7 секунд стають 10 мілісекундами.
drop index if exists idx_sale_lots_method_category;
drop index if exists idx_sale_lots_category_date;

alter table sale_lots add column if not exists sale_category text
  generated always as (sale_method_category(selling_method)) stored;

create index if not exists idx_sale_lots_category_date
  on sale_lots (sale_category, date_published desc nulls last);

-- Навіть після переходу на stored-колонку сам live GROUP BY по ВСІЙ
-- таблиці (131k рядків) лишався нестабільним по часу — прямий connection
-- показував 2.1-2.4с, але через PostgREST це раз-у-раз і 200 (2.1с), і
-- 500 timeout (3.2с) на тому самому запиті без жодних змін — надто
-- близько до межі, щоб покладатись. Той самий фікс, що вже рятував
-- get_distinct_sale_sellers і get_sale_method_trend цієї ж ночі:
-- попередньо порахована маленька таблиця-зведення замість live-агрегації
-- на кожен запит.
create table if not exists public.sale_category_stats (
  category text primary key,
  lot_count bigint not null,
  active_count bigint not null,
  max_value numeric,
  updated_at timestamptz not null default now()
);

create or replace function refresh_sale_category_stats() returns void language sql as $$
  insert into public.sale_category_stats (category, lot_count, active_count, max_value, updated_at)
  select
    sale_category,
    count(*)::bigint,
    count(*) filter (where status not in ('complete', 'cancelled', 'unsuccessful'))::bigint,
    max(value_amount),
    now()
  from public.sale_lots
  where sale_category is not null
  group by sale_category
  on conflict (category) do update set
    lot_count = excluded.lot_count,
    active_count = excluded.active_count,
    max_value = excluded.max_value,
    updated_at = excluded.updated_at;
$$;

-- Той самий контракт (selling_method) — /sales/trends нічого не зламає.
-- drop потрібен, бо PostgreSQL не дозволяє "create or replace" міняти
-- тип результату (returns table) існуючої функції.
drop function if exists get_distinct_selling_methods();

create or replace function get_distinct_selling_methods()
returns table (selling_method text, lot_count bigint, active_count bigint, max_value numeric)
language sql stable as $$
  select category as selling_method, lot_count, active_count, max_value
  from public.sale_category_stats
  order by lot_count desc
$$;

grant execute on function refresh_sale_category_stats() to service_role;
grant select on public.sale_category_stats to anon, authenticated;

alter table public.sale_category_stats enable row level security;
create policy "sale_category_stats public read" on public.sale_category_stats for select using (true);

-- Заповнюємо одразу.
select refresh_sale_category_stats();

create or replace function get_sale_category_sample(p_category text, p_limit int default 15)
returns table (
  id text,
  title text,
  value_amount numeric,
  currency text,
  status text,
  date_published timestamptz,
  seller_name text,
  region text
)
language sql stable as $$
  select id, title, value_amount, currency, status, date_published, seller_name, region
  from sale_lots
  where sale_category = p_category
  order by date_published desc nulls last
  limit p_limit
$$;

grant execute on function get_distinct_selling_methods() to anon, authenticated;
grant execute on function get_sale_category_sample(text, int) to anon, authenticated;

NOTIFY pgrst, 'reload schema';
