-- Programmatic SEO (2026-09-25, Фаза 5 роадмапи — важіль росту №1):
-- публічні сторінки категорій /category/[code]. Той самий патерн, що
-- get_distinct_categories/get_distinct_regions — одна агрегація замість
-- 40 окремих count-запитів для сторінки-хабу /category.
create or replace function get_cpv_division_counts()
returns table (
  division text,
  total_count bigint,
  active_count bigint
) language sql stable as $$
  select
    left(cpv_code, 2) as division,
    count(*)::bigint as total_count,
    count(*) filter (where status like 'active%')::bigint as active_count
  from tenders
  where cpv_code is not null
  group by left(cpv_code, 2)
$$;

grant execute on function get_cpv_division_counts() to anon, authenticated;

NOTIFY pgrst, 'reload schema';
