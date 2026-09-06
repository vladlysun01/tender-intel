-- ==========================================================================
-- ROADMAP-04: Досьє компанії — порівняння з середнім по категорії.
-- Дає контекст числам get_company_analytics: "типова знижка компанії 12%"
-- нічого не каже без "а середня по категорії — 8%".
-- ==========================================================================
create or replace function get_category_benchmark(p_category text)
returns table (
  win_count bigint,
  unique_winners bigint,
  avg_discount_pct numeric,
  avg_bidders numeric
) language sql stable as $$
  with wins as (
    select tb.company_id, tb.bid_amount, t.estimated_value
    from tender_bids tb
    join tenders t on t.id = tb.tender_id
    where t.category = p_category and tb.is_winner = true
  ),
  bidder_counts as (
    select t.id, count(tb.id) as bidder_count
    from tenders t
    left join tender_bids tb on tb.tender_id = t.id
    where t.category = p_category
    group by t.id
  )
  select
    (select count(*) from wins)::bigint,
    (select count(distinct company_id) from wins)::bigint,
    (select round(avg(case when estimated_value > 0 and bid_amount is not null
        then (1 - bid_amount::numeric / estimated_value) * 100 end), 1) from wins),
    (select round(avg(bidder_count), 1) from bidder_counts)
$$;

grant execute on function get_category_benchmark(text) to anon, authenticated;
