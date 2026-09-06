-- ==========================================================================
-- Підмішуємо overdue_ratio з get_recompete_radar() у Win Score — коли для
-- ЦІЄЇ пари замовник+категорія тендери публікуються значно рідше, ніж їхній
-- типовий інтервал (той самий замовник давно не оголошував новий тендер у
-- цій категорії, хоча за графіком уже мав би) — це ознака, що конкретно
-- ЗАРАЗ у цій категорії менш "заскостенілий" ринок, невеликий бонус до
-- оцінки. p_category — опційний параметр (default null): без нього
-- функція поводиться ТОЧНІСІНЬКО як раніше (зворотна сумісність з усіма
-- існуючими викликами).
-- ==========================================================================
-- CREATE OR REPLACE не може змінити список параметрів існуючої функції —
-- це створило б ДРУГИЙ overload (uuid, text) поруч зі старим (uuid), і
-- виклики з одним аргументом (get_fit_score, старий фронтенд) і далі йшли
-- б у СТАРУ версію без бонусу. Спершу видаляємо стару, лише потім створюємо
-- нову з default-параметром — так усі одноаргументні виклики автоматично
-- підуть через новий default null.
drop function if exists get_buyer_analytics(uuid);

create function get_buyer_analytics(p_buyer_id uuid, p_category text default null)
returns table (
  total_tenders bigint,
  unique_winners bigint,
  avg_bidders numeric,
  avg_discount_pct numeric,
  overdue_ratio numeric,
  win_score int
) language sql stable as $$
  with tender_stats as (
    select t.id, count(tb.id) as bidder_count
    from tenders t
    left join tender_bids tb on tb.tender_id = t.id
    where t.buyer_id = p_buyer_id
    group by t.id
  ),
  winner_stats as (
    select tb.company_id, t.estimated_value, tb.bid_amount
    from tender_bids tb
    join tenders t on t.id = tb.tender_id
    where t.buyer_id = p_buyer_id and tb.is_winner = true
  ),
  recompete_pair as (
    select array_agg(date_published order by date_published) as dates
    from tenders
    where buyer_id = p_buyer_id and p_category is not null and category = p_category
      and date_published is not null
    having count(*) >= 2
  ),
  recompete_calc as (
    select
      dates[array_length(dates, 1)] as last_date,
      (extract(epoch from (dates[array_length(dates,1)] - dates[1])) / 86400.0)
        / greatest(array_length(dates,1) - 1, 1) as avg_interval_days
    from recompete_pair
  ),
  overdue as (
    select
      case when avg_interval_days > 0
        then round((extract(epoch from (now() - last_date)) / 86400.0) / avg_interval_days, 2)
        else null
      end as ratio
    from recompete_calc
  ),
  base as (
    select
      (select count(*) from tenders where buyer_id = p_buyer_id)::bigint as total_tenders,
      (select count(distinct company_id) from winner_stats)::bigint as unique_winners,
      (select round(avg(bidder_count), 1) from tender_stats) as avg_bidders,
      (select round(avg(case when estimated_value > 0 and bid_amount is not null
          then (1 - bid_amount::numeric / estimated_value) * 100 end), 1)
       from winner_stats) as avg_discount_pct,
      (select ratio from overdue) as overdue_ratio
  )
  select
    total_tenders, unique_winners, avg_bidders, avg_discount_pct, overdue_ratio,
    -- Win Score: відкритість замовника (0-40) + мала конкуренція (0-30) + м'яка ціна (0-30)
    -- + бонус до +10 за прострочений переторг (overdue_ratio > 1) у цій категорії
    greatest(0, least(100, round(
      coalesce(least(40, (unique_winners::numeric / greatest(total_tenders, 1)) * 40), 20)
      + coalesce(greatest(0, 30 - avg_bidders * 3), 15)
      + coalesce(greatest(0, 30 - avg_discount_pct), 15)
      + coalesce(least(10, greatest(0, overdue_ratio - 1) * 10), 0)
    )))::int as win_score
  from base
$$;

grant execute on function get_buyer_analytics(uuid, text) to anon, authenticated;
