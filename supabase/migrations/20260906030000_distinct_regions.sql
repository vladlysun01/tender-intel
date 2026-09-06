-- ==========================================================================
-- Дашборд (app/(app)/dashboard/page.tsx) роками викликав RPC
-- get_distinct_regions(), якої НІКОЛИ не існувало в схемі — тобто фільтр
-- по регіону на дашборді мовчки не працював (порожній dropdown). Той самий
-- патерн, що й get_distinct_categories: рахуємо по ВСІХ buyers, не по
-- довільній вибірці, сортуємо найпопулярніші регіони першими.
-- ==========================================================================
create or replace function get_distinct_regions()
returns table (
  region text,
  buyer_count bigint
) language sql stable as $$
  select region, count(*)::bigint as buyer_count
  from buyers
  where region is not null
  group by region
  order by buyer_count desc
$$;

grant execute on function get_distinct_regions() to anon, authenticated;
