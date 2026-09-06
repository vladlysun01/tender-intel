-- Радар переторгів показував пари замовник+категорія без жодного посилання
-- на конкретний тендер — клієнт міг тільки читати, нема куди натиснути.
-- Prozorro не має публічної сторінки для окремого "плану" чи прогнозу, тому
-- лінкуємо на ОСТАННІЙ реальний тендер цієї пари в нашій базі (є на що
-- подивитись: як виглядала попередня закупівля цього ж типу).
-- ВАЖЛИВО: додаємо другий параметр (p_offset) — це інша сигнатура функції
-- для Postgres (get_recompete_radar(int) != get_recompete_radar(int,int)),
-- CREATE OR REPLACE тут створив би ДРУГУ перевантажену функцію, а старий
-- виклик з одним аргументом і далі мовчки резолвився б у стару версію без
-- last_tender_id/total_count. Тому спершу дропаємо стару сигнатуру.
drop function if exists get_recompete_radar(int);

-- p_offset додано для пагінації (сторінка "Радар" рендерила лише перші 50
-- рядків і взагалі не мала кнопок гортання) — total_count через window-функцію,
-- щоб фронтенд знав, скільки всього сторінок, без окремого count-запиту.
create or replace function get_recompete_radar(p_limit int default 20, p_offset int default 0)
returns table (
  buyer_id uuid,
  buyer_name text,
  category text,
  region text,
  tender_count bigint,
  avg_interval_days numeric,
  days_since_last numeric,
  overdue_ratio numeric,
  last_tender_id text,
  total_count bigint
) language sql stable as $$
  with pairs as (
    select
      t.buyer_id,
      b.name as buyer_name,
      b.region,
      t.category,
      count(*) as tender_count,
      array_agg(t.date_published order by t.date_published) as dates,
      array_agg(t.id order by t.date_published) as ids
    from tenders t
    join buyers b on b.id = t.buyer_id
    where t.category is not null and t.date_published is not null
    group by t.buyer_id, b.name, b.region, t.category
    having count(*) >= 2
  ),
  intervals as (
    select
      buyer_id, buyer_name, region, category, tender_count,
      dates[array_length(dates, 1)] as last_date,
      ids[array_length(ids, 1)] as last_tender_id,
      (extract(epoch from (dates[array_length(dates,1)] - dates[1])) / 86400.0)
        / greatest(array_length(dates,1) - 1, 1) as avg_interval_days
    from pairs
  )
  select
    buyer_id, buyer_name, category, region, tender_count,
    round(avg_interval_days, 0) as avg_interval_days,
    round(extract(epoch from (now() - last_date)) / 86400.0, 0) as days_since_last,
    round(
      (extract(epoch from (now() - last_date)) / 86400.0) / greatest(avg_interval_days, 1),
      2
    ) as overdue_ratio,
    last_tender_id,
    count(*) over () as total_count
  from intervals
  order by overdue_ratio desc
  limit p_limit
  offset p_offset
$$;

grant execute on function get_recompete_radar(int, int) to anon, authenticated;
