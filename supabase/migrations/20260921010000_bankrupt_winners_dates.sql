-- Запит користувача 2026-09-21 (нотатка для статей): підкріплювати
-- висновок датами — виграв тендер ДО чи ПІСЛЯ внесення справи про
-- банкрутство в реєстр, а не просто "має банкрутство і має перемоги"
-- без хронології. Додаємо дати кожної перемоги (win_dates), щоб
-- scripts/generate-articles.ts міг порівняти з OP_DATE з bankruptcy_info.
drop function if exists get_bankrupt_winners(int);

create or replace function get_bankrupt_winners(p_limit int default 10)
returns table (
  company_id uuid,
  name text,
  edrpou text,
  bankruptcy_info text,
  wins bigint,
  win_dates timestamptz[]
) language sql stable as $$
  select
    c.id, c.name, c.edrpou,
    e.bankruptcy_info,
    count(*) filter (where tb.is_winner) as wins,
    array_agg(coalesce(tb.date_submitted, t.date_published) order by coalesce(tb.date_submitted, t.date_published))
      filter (where tb.is_winner) as win_dates
  from companies c
  join edr_extract e on e.edrpou = c.edrpou
  join tender_bids tb on tb.company_id = c.id and tb.is_winner = true
  join tenders t on t.id = tb.tender_id
  where e.bankruptcy_info is not null
    and c.edrpou !~ '^(\d)\1+$'
  group by c.id, c.name, c.edrpou, e.bankruptcy_info
  having count(*) filter (where tb.is_winner) > 0
  order by wins desc
  limit p_limit
$$;
