-- Реальний баг, знайдений користувачем зі скріна: випадний список типу
-- лота на /sales/trends показував один і той самий пункт по 6-12 разів
-- ("Оренда майна" ×12, "Приватизація" ×6...). Причина не в сортуванні —
-- get_distinct_selling_methods() віддавала СИРІ технічні коди Prozorro
-- (50 різних значень типу "legacyBasicSell-english", "basicSell-dutch"),
-- а клієнтський methodLabel() мапив КІЛЬКА різних сирих кодів на ОДИН
-- український лейбл, не дедуплікуючи список за лейблом. get_sale_method_trend
-- теж рахувала лише по ОДНОМУ сирому коду, а не по всій згрупованій
-- категорії — тобто навіть коли фільтр працював, дані по вибраній
-- категорії були неповними (бракувало даних з інших технічних варіантів
-- тієї самої категорії).
--
-- sale_method_category() — той самий поділ, що вже був у клієнтському
-- methodLabel(), але тепер джерело правди одне (SQL), і додано явні
-- категорії для того, що раніше просто провалювалось у непідписаний
-- англомовний fallback (landArrested — 16 930 лотів, третя за розміром
-- категорія! bankRuptcy, alienation, sanctionedAssets, armaProperty,
-- nonperformingLoans).
create or replace function sale_method_category(m text) returns text language sql immutable as $$
  select case
    when m is null then null
    when m ~* 'privatization' then 'privatization'
    when m ~* 'landarrested' then 'landArrested'
    when m ~* 'landrental' then 'landRental'
    when m ~* 'lease' then 'lease'
    when m ~* 'railwaycargo' then 'railwayCargo'
    when m ~* 'subsoil' then 'subsoil'
    when m ~* 'sell' then 'sell'
    when m ~* 'bankruptcy' then 'bankruptcy'
    when m ~* 'nonperformingloans' then 'nonperformingLoans'
    when m ~* 'armaproperty' then 'armaProperty'
    when m ~* 'sanctionedassets' then 'sanctionedAssets'
    when m ~* 'alienation' then 'alienation'
    else 'other'
  end
$$;

-- Той самий контракт (назва колонки selling_method), лише значення в
-- ній тепер — згрупована категорія, не сирий код: клієнту не треба
-- нічого міняти в тому, ЯК він читає відповідь, лише мапу лейблів.
create or replace function get_distinct_selling_methods()
returns table (selling_method text, lot_count bigint)
language sql stable as $$
  select sale_method_category(selling_method) as selling_method, count(*)::bigint as lot_count
  from sale_lots
  where selling_method is not null
  group by sale_method_category(selling_method)
  order by lot_count desc
$$;

create or replace function get_sale_method_trend(p_method text)
returns table (month date, avg_value numeric, lot_count bigint)
language sql stable as $$
  select
    date_trunc('month', date_published)::date as month,
    round(avg(value_amount), 0) as avg_value,
    count(*)::bigint as lot_count
  from public.sale_lots
  where sale_method_category(selling_method) = p_method
    and date_published is not null
    and value_amount is not null and value_amount > 0
  group by date_trunc('month', date_published)
  order by month
$$;

grant execute on function sale_method_category(text) to anon, authenticated;
grant execute on function get_distinct_selling_methods() to anon, authenticated;
grant execute on function get_sale_method_trend(text) to anon, authenticated;

NOTIFY pgrst, 'reload schema';
