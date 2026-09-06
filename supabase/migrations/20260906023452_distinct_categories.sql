-- ==========================================================================
-- Селектор категорій на сторінці "Тренди" брав перші 2000 тендерів БЕЗ
-- сортування і виводив унікальні категорії звідти — при великій базі це
-- довільна вибірка, яка могла просто не зачепити категорії з реальним
-- розкидом по місяцях (саме ті, що потрібні для графіка). Натомість —
-- нормальний SELECT DISTINCT по всій таблиці, з кількістю тендерів на
-- категорію (щоб сортувати найпопулярніші першими).
-- ==========================================================================
create or replace function get_distinct_categories()
returns table (
  category text,
  tender_count bigint
) language sql stable as $$
  select category, count(*)::bigint as tender_count
  from tenders
  where category is not null
  group by category
  order by tender_count desc
$$;

grant execute on function get_distinct_categories() to anon, authenticated;
