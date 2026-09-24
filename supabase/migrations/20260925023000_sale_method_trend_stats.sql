-- Продовження фіксу категорій (2026-09-25): навіть з функціональним
-- індексом на sale_method_category(selling_method), get_sale_method_trend
-- для великих категорій (напр. "lease" — 46 644 рядки) все одно впирається
-- в statement timeout PostgREST (7.6с виконання) — Index Scan повертає
-- забагато рядків, кожен вимагає heap-fetch для date_published/value_amount,
-- яких нема в самому індексі. Той самий підхід, що й sale_seller_stats:
-- попередньо порахована таблиця-зведення (категорія × місяць) замість
-- live-агрегації на кожен запит.
create table if not exists public.sale_method_trend_stats (
  category text not null,
  month date not null,
  avg_value numeric,
  lot_count bigint not null,
  updated_at timestamptz not null default now(),
  primary key (category, month)
);

create or replace function refresh_sale_method_trend_stats() returns void language sql as $$
  insert into public.sale_method_trend_stats (category, month, avg_value, lot_count, updated_at)
  select
    sale_method_category(selling_method),
    date_trunc('month', date_published)::date,
    round(avg(value_amount), 0),
    count(*)::bigint,
    now()
  from public.sale_lots
  where selling_method is not null
    and date_published is not null
    and value_amount is not null and value_amount > 0
  group by sale_method_category(selling_method), date_trunc('month', date_published)
  on conflict (category, month) do update set
    avg_value = excluded.avg_value,
    lot_count = excluded.lot_count,
    updated_at = excluded.updated_at;
$$;

-- Той самий контракт (сигнатура), сторінка /sales/trends не потребує змін.
create or replace function get_sale_method_trend(p_method text)
returns table (month date, avg_value numeric, lot_count bigint)
language sql stable as $$
  select month, avg_value, lot_count
  from public.sale_method_trend_stats
  where category = p_method
  order by month
$$;

grant execute on function get_sale_method_trend(text) to anon, authenticated;
grant execute on function refresh_sale_method_trend_stats() to service_role;
grant select on public.sale_method_trend_stats to anon, authenticated;

alter table public.sale_method_trend_stats enable row level security;
create policy "sale_method_trend_stats public read" on public.sale_method_trend_stats for select using (true);

-- Заповнюємо одразу.
select refresh_sale_method_trend_stats();

NOTIFY pgrst, 'reload schema';
