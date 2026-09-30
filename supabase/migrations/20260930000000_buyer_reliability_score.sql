-- ==========================================================================
-- "Надійність замовника" v1 (2026-09-30, ROADMAP-18 — фіча-ідея, схвалена
-- користувачем: "почнемо з номеру 1").
--
-- Початкова ідея була "затримка оплати замовником" — перевірено напряму
-- в публічному Prozorro API (api/2.5): поля contract.dateSigned,
-- contract.period, contract.terminationDetails НЕ заповнені майже ніде
-- (перевірено на ~18 випадкових завершених тендерах, усі null) — цих
-- даних просто немає в публічному API, будувати на них нічого не можна.
--
-- Реальний і вже наявний в НАШІЙ базі сигнал (без жодного нового синку!)
-- — tenders.status = 'cancelled' по buyer_id. Калібрований емпірично на
-- 4476 замовниках з ≥10 тендерами: середній % скасувань 0.73%, лише 269
-- (~6%) перевищують 5%, 56 (~1.25%) — 10%, 33 (~0.7%) — 15%. Тобто
-- >15% скасувань — це справді рідкісний і показовий викид, не шум.
--
-- Що це насправді вимірює: НЕ "чи платить замовник вчасно" (цих даних
-- немає), а "чи часто замовник оголошує тендер і потім скасовує його
-- вже після подання заявок" — теж реальний біль для постачальника
-- (витрачений час на підготовку заявки), просто інша метрика, ніж
-- спершу задумувалась. Мінімум 10 тендерів для показу прапорця —
-- менше вважається недостатньою вибіркою (уникнути "1 з 2 скасовано =
-- 50%" шуму).
-- ==========================================================================

drop function if exists get_buyer_analytics(uuid, text);

create or replace function get_buyer_analytics(p_buyer_id uuid, p_category text default null::text)
returns table (
  total_tenders bigint,
  unique_winners bigint,
  avg_bidders numeric,
  avg_discount_pct numeric,
  overdue_ratio numeric,
  win_score int,
  cancelled_tenders bigint,
  cancel_pct numeric,
  reliability_flag text
)
language sql stable as $$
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
      (select ratio from overdue) as overdue_ratio,
      (select count(*) from tenders where buyer_id = p_buyer_id and status = 'cancelled')::bigint as cancelled_tenders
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
    )))::int as win_score,
    cancelled_tenders,
    case when total_tenders > 0 then round(100.0 * cancelled_tenders / total_tenders, 1) else null end as cancel_pct,
    case
      when total_tenders < 10 then null
      when cancelled_tenders::numeric / total_tenders > 0.15 then 'risky'
      when cancelled_tenders::numeric / total_tenders > 0.05 then 'elevated'
      else 'reliable'
    end as reliability_flag
  from base
$$;

-- DROP FUNCTION скидає раніше надані гранти — на відміну від звичайних
-- таблиць, Postgres за замовчуванням дає EXECUTE на нову функцію PUBLIC,
-- тож анонімний доступ фактично не зламався, але явний grant лишаємо
-- заради того самого патерну, що і в initial_schema.sql/win_score_overdue.sql.
grant execute on function get_buyer_analytics(uuid, text) to anon, authenticated;
