-- "Тендерні ризик-сигнали" по компанії — вузька, специфічна для закупівель
-- версія того, за що клієнти платять YouControl (6500 грн/міс) широким
-- набором держреєстрів. Спроба живого підключення реєстру санкцій РНБО
-- (drs.nsdc.gov.ua) провалилась — сайт за Cloudflare bot-захистом, 403 на
-- будь-який серверний запит без браузера. Замість ненадійної (і в разі
-- збою — небезпечно оманливої: "не в санкціях", бо запит не пройшов)
-- живої інтеграції рахуємо сигнали з ВЛАСНИХ даних тендерної історії —
-- те, чого немає в жодного конкурента, бо вони не мають доступу до
-- bid-рівня Prozorro в такому вигляді.
--
-- Формулювання свідомо обережні ("можлива ознака", а не звинувачення) —
-- це статистичні сигнали для перевірки, а не висновок про компанію.
create or replace function get_company_risk_signals(p_company_id uuid)
returns table (
  total_wins bigint,
  buyer_concentration_pct numeric,
  top_buyer_name text,
  category_spread_count bigint,
  recent_win_share_pct numeric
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
  recent as (select count(*) as n from wins where win_date >= now() - interval '180 days')
  select
    (select n from win_count)::bigint,
    case when (select n from win_count) > 0
      then round((select wins from top_buyer)::numeric / (select n from win_count) * 100, 1)
      else null end,
    (select buyer_name from top_buyer),
    (select count(*) from bid_categories)::bigint,
    case when (select n from win_count) > 0
      then round((select n from recent)::numeric / (select n from win_count) * 100, 1)
      else null end
$$;

grant execute on function get_company_risk_signals(uuid) to anon, authenticated;
