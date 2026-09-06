-- ==========================================================================
-- get_fit_score тепер передає категорію в get_buyer_analytics, щоб
-- buyer_component теж враховував overdue_ratio (прострочений переторг)
-- саме для категорії ЦЬОГО тендеру, а не тільки замовника загалом.
-- ==========================================================================
create or replace function get_fit_score(p_tender_id text)
returns table (
  fit_score int,
  buyer_component int,
  competition_component int,
  avg_bidders numeric,
  label text
) language sql stable as $$
  with target as (
    select id, buyer_id, category from tenders where id = p_tender_id
  ),
  buyer_score as (
    select coalesce(ba.win_score, 50) as win_score
    from target tg
    left join lateral get_buyer_analytics(tg.buyer_id, tg.category) ba on true
  ),
  bidder_counts as (
    select t.id, count(tb.id) as bidder_count
    from tenders t
    cross join target tg
    left join tender_bids tb on tb.tender_id = t.id
    where t.id <> tg.id and t.category = tg.category
    group by t.id
  ),
  calc as (
    select
      (select win_score from buyer_score) as buyer_component,
      case
        when (select avg(bidder_count) from bidder_counts) is null then 50
        when (select avg(bidder_count) from bidder_counts) <= 1 then 90
        when (select avg(bidder_count) from bidder_counts) <= 2 then 75
        when (select avg(bidder_count) from bidder_counts) <= 4 then 55
        else 35
      end as competition_component,
      (select avg(bidder_count) from bidder_counts) as avg_bidders
  ),
  scored as (
    select
      calc.*,
      round(0.6 * calc.buyer_component + 0.4 * calc.competition_component)::int as fit_score
    from calc
  )
  select
    scored.fit_score,
    scored.buyer_component::int,
    scored.competition_component::int,
    round(scored.avg_bidders, 1) as avg_bidders,
    case
      when scored.fit_score >= 65 then 'Варто подаватись'
      when scored.fit_score >= 35 then 'Помірно цікаво'
      else 'Ризиковано'
    end as label
  from scored
$$;

grant execute on function get_fit_score(text) to anon, authenticated;
