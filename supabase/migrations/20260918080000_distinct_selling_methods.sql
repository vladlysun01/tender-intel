-- ==========================================================================
-- Фільтр "Усі типи" на /sales мав жорстко захардкоджений список лише з
-- 4 значень selling_method — база тим часом виросла до 14 реальних
-- варіантів (legacySmallPrivatization-english, legacyRailwayCargo-english,
-- legacyCommercialSell-* тощо), 10 з яких просто не можна було відфільтрувати
-- і які показувались сирим ENUM-рядком у картках лотів. Той самий патерн,
-- що вже є для тендерних категорій/регіонів.
-- ==========================================================================
create or replace function get_distinct_selling_methods()
returns table (
  selling_method text,
  lot_count bigint
) language sql stable as $$
  select selling_method, count(*)::bigint as lot_count
  from sale_lots
  where selling_method is not null
  group by selling_method
  order by lot_count desc
$$;

grant execute on function get_distinct_selling_methods() to anon, authenticated;
