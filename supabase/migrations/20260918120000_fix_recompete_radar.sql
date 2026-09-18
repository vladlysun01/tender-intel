-- ==========================================================================
-- get_sale_recompete_radar перевизначено: попередня версія join'илась по
-- previous_auction_id, якого ніколи не існувало як реального поля
-- (див. 20260918110000). Реальний механізм — lot_group_id (спільний для
-- всіх спроб продажу того самого активу) + attempt_number.
-- Для кожної групи бере ДВІ останні спроби (за attempt_number) і показує
-- зміну ціни між ними — саме той сигнал "актив не продався за стару
-- ціну, перевиставили дешевше/дорожче", що й просив користувач.
-- ==========================================================================
drop function if exists get_sale_recompete_radar(int);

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
  price_change_pct numeric,
  attempt_number int
) language sql stable as $$
  with ranked as (
    select
      id, title, selling_method, region, locality, value_amount, currency, status,
      date_published, lot_group_id, attempt_number,
      row_number() over (partition by lot_group_id order by attempt_number desc nulls last, date_published desc nulls last) as rn
    from public.sale_lots
    where lot_group_id is not null
  )
  select
    cur.id, cur.title, cur.selling_method, cur.region, cur.locality, cur.value_amount, cur.currency, cur.status,
    cur.date_published,
    prev.id, prev.value_amount, prev.status,
    round(case when prev.value_amount > 0 and cur.value_amount is not null
      then ((cur.value_amount - prev.value_amount) / prev.value_amount) * 100 end, 1),
    cur.attempt_number
  from ranked cur
  join ranked prev on prev.lot_group_id = cur.lot_group_id and prev.rn = 2
  where cur.rn = 1
  order by cur.date_published desc nulls last
  limit p_limit
$$;
grant execute on function get_sale_recompete_radar(int) to anon, authenticated;
