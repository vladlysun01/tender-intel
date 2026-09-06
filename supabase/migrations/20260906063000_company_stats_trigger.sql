-- ==========================================================================
-- total_bids/total_wins на companies рахувались вручну в sync-prozorro.ts:
-- 1. НЕ атомарно (read-then-write — гонка при паралельних синках).
-- 2. total_bids інкрементувався на КОЖЕН повторний прохід того самого
--    тендеру (backfill/historical-sample/повторний cron) — подвійний
--    рахунок при будь-якому переспрацюванні, не тільки перший раз.
-- 3. total_wins взагалі не інкрементувався, а ЗАВЖДИ ставився в 1 —
--    компанія з 5 реальними перемогами показувала б total_wins=1.
--
-- Рішення: рахуємо це не вручну в коді, а тригером із самого джерела
-- правди (tender_bids) — завжди коректно, незалежно від того, скільки
-- разів і в якому порядку синк торкнеться одного й того самого тендеру.
-- ==========================================================================
create or replace function recalc_company_stats()
returns trigger
language plpgsql
as $$
declare
  affected_id uuid;
begin
  for affected_id in
    select distinct id from (
      values (case when TG_OP = 'DELETE' then null else NEW.company_id end),
             (case when TG_OP in ('DELETE', 'UPDATE') then OLD.company_id else null end)
    ) as ids(id)
    where id is not null
  loop
    update companies set
      total_bids = (select count(*) from tender_bids where company_id = affected_id),
      total_wins = (select count(*) from tender_bids where company_id = affected_id and is_winner = true)
    where id = affected_id;
  end loop;
  return coalesce(NEW, OLD);
end;
$$;

drop trigger if exists trg_recalc_company_stats on tender_bids;
create trigger trg_recalc_company_stats
  after insert or update or delete on tender_bids
  for each row execute function recalc_company_stats();

-- Одноразово перераховуємо ВЖЕ зіпсовані дані (total_wins=1 замість
-- реальної кількості, total_bids задвоєний повторними прогонами backfill).
update companies set
  total_bids = (select count(*) from tender_bids where company_id = companies.id),
  total_wins = (select count(*) from tender_bids where company_id = companies.id and is_winner = true);
