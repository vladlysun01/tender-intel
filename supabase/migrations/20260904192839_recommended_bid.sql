-- ==========================================================================
-- ROADMAP-02: Рекомендована ціна заявки.
--
-- Логіка: беремо реальну знижку переможців від очікуваної вартості —
-- спершу серед тендерів ТОГО Ж замовника в тій самій категорії (найточніше,
-- бо в кожного замовника своя манера оцінювати кошторис), і якщо даних
-- замало (< 3 переможці) — падаємо на всю категорію загалом. Далі коригуємо
-- на конкуренцію: чим менше учасників у категорії в середньому, тим менша
-- знижка потрібна для перемоги (не варто демпінгувати, якщо конкурентів
-- майже нема) — множник 0.7 при ≤2 учасниках, 0.9 при ≤4, інакше без змін.
--
-- Це ЕВРИСТИКА на реальній історії, не гарантія перемоги — так і подається
-- в інтерфейсі. sample_size < 3 -> scope='insufficient_data', усі поля з
-- рекомендацією null, фронтенд показує "недостатньо даних".
-- ==========================================================================
create or replace function get_recommended_bid(p_tender_id text)
returns table (
  estimated_value numeric,
  sample_size bigint,
  avg_discount_pct numeric,
  competition_factor numeric,
  suggested_discount_pct numeric,
  suggested_price numeric,
  avg_bidders numeric,
  scope text
) language sql stable as $$
  with target as (
    select id, buyer_id, category, estimated_value from tenders where id = p_tender_id
  ),
  buyer_category_wins as (
    select tb.bid_amount, t.estimated_value
    from tender_bids tb
    join tenders t on t.id = tb.tender_id
    cross join target tg
    where tb.is_winner = true and t.id <> tg.id
      and t.buyer_id = tg.buyer_id and t.category = tg.category
      and t.estimated_value > 0 and tb.bid_amount is not null
  ),
  category_wins as (
    select tb.bid_amount, t.estimated_value
    from tender_bids tb
    join tenders t on t.id = tb.tender_id
    cross join target tg
    where tb.is_winner = true and t.id <> tg.id
      and t.category = tg.category
      and t.estimated_value > 0 and tb.bid_amount is not null
  ),
  bidder_counts as (
    select t.id, count(tb.id) as bidder_count
    from tenders t
    cross join target tg
    left join tender_bids tb on tb.tender_id = t.id
    where t.id <> tg.id and t.category = tg.category
    group by t.id
  ),
  picked as (
    select
      case
        when (select count(*) from buyer_category_wins) >= 3 then 'buyer_category'
        when (select count(*) from category_wins) >= 3 then 'category'
        else 'insufficient_data'
      end as scope
  ),
  stats as (
    select
      p.scope,
      case p.scope
        when 'buyer_category' then (select count(*) from buyer_category_wins)
        when 'category' then (select count(*) from category_wins)
        else 0
      end as sample_size,
      case p.scope
        when 'buyer_category' then (select avg((1 - bid_amount::numeric / estimated_value) * 100) from buyer_category_wins)
        when 'category' then (select avg((1 - bid_amount::numeric / estimated_value) * 100) from category_wins)
        else null
      end as raw_avg_discount,
      (select avg(bidder_count) from bidder_counts) as avg_bidders
    from picked p
  )
  select
    tg.estimated_value,
    s.sample_size,
    round(s.raw_avg_discount, 1) as avg_discount_pct,
    round(
      case when s.avg_bidders <= 2 then 0.7 when s.avg_bidders <= 4 then 0.9 else 1.0 end,
      2
    ) as competition_factor,
    round(
      greatest(0, s.raw_avg_discount * (case when s.avg_bidders <= 2 then 0.7 when s.avg_bidders <= 4 then 0.9 else 1.0 end)),
      1
    ) as suggested_discount_pct,
    round(
      tg.estimated_value * (
        1 - greatest(0, s.raw_avg_discount * (case when s.avg_bidders <= 2 then 0.7 when s.avg_bidders <= 4 then 0.9 else 1.0 end)) / 100
      ),
      0
    ) as suggested_price,
    round(s.avg_bidders, 1) as avg_bidders,
    s.scope
  from target tg, stats s
$$;

grant execute on function get_recommended_bid(text) to anon, authenticated;
