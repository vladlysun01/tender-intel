-- Фікс двох реальних проблем з даними, знайдених ЕМПІРИЧНО (не
-- здогадом) перед першим запуском генератора статей (2026-09-20):
--
-- 1) "Оборонний постачальник" (ЄДРПОУ 88888888, 1394 перемоги!) і ФОП з
--    ЄДРПОУ 0000000000 — плейсхолдери, не реальні компанії (Prozorro
--    ховає реального переможця в засекречених оборонних закупівлях під
--    таким плейсхолдером). Публікація цього як "реальна компанія" була б
--    фактичною помилкою. Фільтр: ЄДРПОУ з усіх однакових цифр — geть.
-- 2) is_terminated в get_bankrupt_winners рахував і звичайну
--    реорганізацію (110 зі 111 "припинених" компаній — саме
--    реорганізація, НЕ банкрутство). Лишаємо тільки bankruptcy_info
--    (структуроване поле з реальною судовою справою про банкрутство/
--    санацію) — набагато надійніший сигнал.
drop function if exists get_top_risk_companies(int, int);
drop function if exists get_bankrupt_winners(int);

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
  where c.edrpou !~ '^(\d)\1+$' -- відсікаємо плейсхолдери на кшталт 88888888/0000000000
  order by (cw.sole_wins::numeric / cw.total_wins) desc, cw.total_wins desc
  limit p_limit
$$;

create or replace function get_bankrupt_winners(p_limit int default 10)
returns table (
  company_id uuid,
  name text,
  edrpou text,
  bankruptcy_info text,
  wins bigint
) language sql stable as $$
  select
    c.id, c.name, c.edrpou,
    e.bankruptcy_info,
    count(*) filter (where tb.is_winner) as wins
  from companies c
  join edr_extract e on e.edrpou = c.edrpou
  join tender_bids tb on tb.company_id = c.id and tb.is_winner = true
  where e.bankruptcy_info is not null
    and c.edrpou !~ '^(\d)\1+$'
  group by c.id, c.name, c.edrpou, e.bankruptcy_info
  having count(*) filter (where tb.is_winner) > 0
  order by wins desc
  limit p_limit
$$;
