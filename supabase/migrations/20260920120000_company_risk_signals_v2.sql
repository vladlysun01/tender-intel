-- Постгрес не дає CREATE OR REPLACE змінити тип повернення існуючої
-- функції — спершу видаляємо стару версію (20260906190000).
drop function if exists get_company_risk_signals(uuid);

-- Розширення get_company_risk_signals (20260906190000) двома новими
-- сигналами — дослідження й вибір саме цих метрик серед того, що
-- перевіряє YouControl (590 факторів, здебільшого держреєстри, яких у
-- нас нема) — розмова з користувачем 2026-09-20:
--
-- - shared_address_count: "адреса масової реєстрації" — скільки ІНШИХ
--   компаній зареєстровано за тією ж адресою+регіоном. Перевірено вручну
--   на реальних даних: 10 різних компаній за однією адресою в
--   Харківському р-ні. length(address) > 20 і виняток на "бенефіціар"
--   відсікають типове сміття в полі (короткі значення на кшталт "Київ",
--   "57", і "БО відсутній" boilerplate з держреєстру).
-- - sole_bidder_win_pct: компанія — постійно ЄДИНИЙ учасник тендеру
--   (перемога без реальної конкуренції). Той самий tender_bids, що вже
--   рахує total_wins/buyer_concentration_pct тут.
--
-- НЕ додано "нова компанія одразу виграє великий тендер" — перевірено:
-- companies.first_seen_at ставиться на now() при першій синхронізації
-- В НАШУ базу (не коли компанія реально з'явилась на ринку), а весь наш
-- sync має вік лише ~16 днів — прапорець спрацював би для ~100% компаній.
create or replace function get_company_risk_signals(p_company_id uuid)
returns table (
  total_wins bigint,
  buyer_concentration_pct numeric,
  top_buyer_name text,
  category_spread_count bigint,
  recent_win_share_pct numeric,
  shared_address_count bigint,
  sole_bidder_wins bigint,
  sole_bidder_win_pct numeric
) language sql stable as $$
  with wins as (
    select
      tb.tender_id,
      b.name as buyer_name,
      coalesce(tb.date_submitted, t.date_published) as win_date
    from tender_bids tb
    join tenders t on t.id = tb.tender_id
    join buyers b on b.id = t.buyer_id
    where tb.company_id = p_company_id and tb.is_winner = true
  ),
  bid_categories as (
    select distinct t.category
    from tender_bids tb
    join tenders t on t.id = tb.tender_id
    where tb.company_id = p_company_id and t.category is not null
  ),
  top_buyer as (
    select buyer_name, count(*) as wins
    from wins
    where buyer_name is not null
    group by buyer_name
    order by wins desc
    limit 1
  ),
  win_count as (select count(*) as n from wins),
  recent as (select count(*) as n from wins where win_date >= now() - interval '180 days'),
  target as (
    select address, region from companies where id = p_company_id
  ),
  address_peers as (
    select case
      when t.address is null or length(t.address) <= 20 or t.address ilike '%бенефіціар%' then 0
      else (
        select count(*) - 1 from companies c
        where c.address = t.address and c.region is not distinct from t.region
      )
    end as cnt
    from target t
  ),
  bidder_counts as (
    select tender_id, count(*) as n
    from tender_bids
    where tender_id in (select tender_id from wins)
    group by tender_id
  ),
  sole_wins as (
    select count(*) as cnt from bidder_counts where n = 1
  )
  select
    (select n from win_count)::bigint,
    case when (select n from win_count) > 0
      then round((select wins from top_buyer)::numeric / (select n from win_count) * 100, 1)
      else null end,
    (select buyer_name from top_buyer),
    (select count(*) from bid_categories)::bigint,
    case when (select n from win_count) > 0
      then round((select n from recent)::numeric / (select n from win_count) * 100, 1)
      else null end,
    (select cnt from address_peers)::bigint,
    (select cnt from sole_wins)::bigint,
    case when (select n from win_count) > 0
      then round((select cnt from sole_wins)::numeric / (select n from win_count) * 100, 1)
      else null end
$$;

grant execute on function get_company_risk_signals(uuid) to anon, authenticated;
