-- ==========================================================================
-- get_sale_recompete_radar перевизначено з пагінацією (limit+offset,
-- total_count у кожному рядку) — раніше жорстко капалось на p_limit
-- без способу побачити наступну сторінку.
-- ==========================================================================
drop function if exists get_sale_recompete_radar(int);

create or replace function get_sale_recompete_radar(p_limit int default 30, p_offset int default 0)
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
  price_change_pct numeric,
  attempt_number int,
  total_count bigint
) language sql stable as $$
  with ranked as (
    select
      id, title, selling_method, region, locality, value_amount, currency, status,
      date_published, lot_group_id, attempt_number,
      row_number() over (partition by lot_group_id order by attempt_number desc nulls last, date_published desc nulls last) as rn
    from public.sale_lots
    where lot_group_id is not null
  ),
  pairs as (
    select
      cur.id, cur.title, cur.selling_method, cur.region, cur.locality, cur.value_amount, cur.currency, cur.status,
      cur.date_published,
      prev.id as previous_lot_id, prev.value_amount as previous_value_amount, prev.status as previous_status,
      round(case when prev.value_amount > 0 and cur.value_amount is not null
        then ((cur.value_amount - prev.value_amount) / prev.value_amount) * 100 end, 1) as price_change_pct,
      cur.attempt_number
    from ranked cur
    join ranked prev on prev.lot_group_id = cur.lot_group_id and prev.rn = 2
    where cur.rn = 1
  )
  select *, (select count(*) from pairs)::bigint as total_count
  from pairs
  order by date_published desc nulls last
  limit p_limit offset p_offset
$$;
grant execute on function get_sale_recompete_radar(int, int) to anon, authenticated;
