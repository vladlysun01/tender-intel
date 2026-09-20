-- Дані для генераторів статей (scripts/generate-articles.ts) — агрегати
-- по ВСІХ компаніях одразу, на відміну від get_company_risk_signals
-- (одна компанія за раз). Той самий підхід виявлення перемог
-- (tender_bids.is_winner = true) і "єдиний учасник" (bidder_counts),
-- що вже в get_company_risk_signals (20260920120000).

-- Компанії, що системно перемагають як єдиний учасник тендеру — сировина
-- для "ризик-розслідування" (кандидати, НЕ звинувачення — стаття формулює
-- обережно, як і /companies/[id]).
create or replace function get_top_risk_companies(p_min_wins int default 5, p_limit int default 10)
returns table (
  company_id uuid,
  name text,
  edrpou text,
  total_wins bigint,
  sole_bidder_wins bigint,
  sole_bidder_win_pct numeric
) language sql stable as $$
  with wins as (
    select tb.company_id, tb.tender_id
    from tender_bids tb
    where tb.is_winner = true
  ),
  bidder_counts as (
    select tender_id, count(*) as n from tender_bids group by tender_id
  ),
  company_wins as (
    select
      w.company_id,
      count(*) as total_wins,
      count(*) filter (where bc.n = 1) as sole_wins
    from wins w
    join bidder_counts bc on bc.tender_id = w.tender_id
    group by w.company_id
    having count(*) >= p_min_wins
  )
  select
    c.id, c.name, c.edrpou,
    cw.total_wins::bigint,
    cw.sole_wins::bigint,
    round(cw.sole_wins::numeric / cw.total_wins * 100, 1)
  from company_wins cw
  join companies c on c.id = cw.company_id
  order by (cw.sole_wins::numeric / cw.total_wins) desc, cw.total_wins desc
  limit p_limit
$$;

grant execute on function get_top_risk_companies(int, int) to service_role;

-- Компанії з позначкою банкрутства/припинення в ЄДР (edr_extract), які
-- мають реальні перемоги в тендерах — сировина для "банкрут виграв
-- тендер".
create or replace function get_bankrupt_winners(p_limit int default 10)
returns table (
  company_id uuid,
  name text,
  edrpou text,
  is_terminated boolean,
  bankruptcy_info text,
  termination_info text,
  wins bigint
) language sql stable as $$
  select
    c.id, c.name, c.edrpou,
    e.is_terminated, e.bankruptcy_info, e.termination_info,
    count(*) filter (where tb.is_winner) as wins
  from companies c
  join edr_extract e on e.edrpou = c.edrpou
  join tender_bids tb on tb.company_id = c.id and tb.is_winner = true
  where e.is_terminated = true or e.bankruptcy_info is not null
  group by c.id, c.name, c.edrpou, e.is_terminated, e.bankruptcy_info, e.termination_info
  having count(*) filter (where tb.is_winner) > 0
  order by wins desc
  limit p_limit
$$;

grant execute on function get_bankrupt_winners(int) to service_role;
