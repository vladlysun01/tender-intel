-- ==========================================================================
-- Четвертий генератор статей "buyer_spotlight" (2026-10-02, запит
-- користувача: "додай інший генератор статей також") — працює на вже
-- наявній історії тендерів, НЕ залежить від свіжих даних Prozorro-синку
-- (синк навмисно вимкнений з 25.09 через ліміт Supabase-бази): кожен
-- запуск обирає ОДНОГО замовника з високим % скасувань (ту саму
-- метрику, що вже рахує get_buyer_analytics для /buyer/[id]), якого ще
-- не висвітлювали — ротація по замовниках, не по нових тендерах, тож
-- захист-від-дублю risk_investigation/bankrupt_winners сюди не
-- застосовується і контенту вистачить надовго (33+ замовників з >15%
-- скасувань, перевірено емпірично 2026-09-30).
-- ==========================================================================

create or replace function get_buyer_spotlight_candidate(p_exclude_ids uuid[] default '{}')
returns table (
  buyer_id uuid,
  name text,
  region text,
  total_tenders bigint,
  cancelled_tenders bigint,
  cancel_pct numeric
)
language sql stable as $$
  select b.id, b.name, b.region,
    count(*)::bigint as total_tenders,
    count(*) filter (where t.status = 'cancelled')::bigint as cancelled_tenders,
    round(100.0 * count(*) filter (where t.status = 'cancelled') / count(*), 1) as cancel_pct
  from tenders t
  join buyers b on b.id = t.buyer_id
  where b.id <> all(p_exclude_ids)
  group by b.id, b.name, b.region
  having count(*) >= 10
    and count(*) filter (where t.status = 'cancelled')::numeric / count(*) > 0.10
  order by cancel_pct desc, total_tenders desc
  limit 1
$$;

grant execute on function get_buyer_spotlight_candidate(uuid[]) to service_role;
