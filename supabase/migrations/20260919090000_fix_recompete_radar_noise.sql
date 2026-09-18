-- Реальний баг, знайдений користувачем 2026-09-19: топ радару переторгів
-- показував пари замовник+категорія з "days_since_last" у ТИСЯЧІ днів
-- (4135 днів ≈ 11 років) — виглядало як явно застарілі/сміттєві дані.
--
-- Причина не в даті самій собі (вона реальна), а в тому, що ці пари мали
-- РІВНО 2 тендери, опубліковані з різницею в кілька МІЛІСЕКУНД (той самий
-- тендер потрапив у вибірку двічі — по одному рядку на кожен лот/позицію).
-- avg_interval_days у такому разі рахується як ~0, GREATEST(...,1) підтягує
-- його до 1 дня — і days_since_last (реальні роки) поділені на "1 день"
-- дають абсурдний overdue_ratio у тисячі, який виштовхує ці статистичні
-- викиди на сам верх сортування "overdue_ratio desc", витісняючи реальні
-- регулярні пари.
--
-- Фікс: відсікаємо статистичний шум прямо в having-умові —
--   tender_count >= 3 (два тендери це не "патерн", а лише одна пара
--     інтервалів, надто крихко для середнього)
--   avg_interval_days >= 14 (реальні публічні закупівлі не повторюються
--     по тій самій категорії за лічені дні — такий "інтервал" майже
--     напевно дублікат/артефакт, а не справжня періодичність)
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
    having count(*) >= 3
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
  where avg_interval_days >= 14
  order by overdue_ratio desc
  limit p_limit
  offset p_offset
$$;

grant execute on function get_recompete_radar(int, int) to anon, authenticated;
