-- ==========================================================================
-- Bid Pipeline — канбан-дошка замість плоского списку saved_tenders.
-- Знайдено як реальну прогалину порівняно з європейським конкурентом
-- (TenderPulse.io, 2026-09-17): вони мають drag-and-drop канбан з
-- bid/no-bid статусами, у нас "збережені тендери" — просто список.
--
-- Особистий (per-user) конвеєр зараз — команд/організацій ще не існує
-- (усе прив'язано до auth.uid(), навіть tender_notes спеціально закрили
-- від чужих очей раніше). Колонка status готова під майбутній командний
-- тариф без переробок структури — тоді додасться team_id, і той самий
-- статус працюватиме на спільній дошці.
-- ==========================================================================
alter table public.saved_tenders
  add column if not exists status text not null default 'saved',
  -- 'saved' | 'reviewing' | 'preparing' | 'submitted' | 'won' | 'lost' | 'withdrawn'
  add column if not exists status_updated_at timestamptz not null default now();

create index if not exists idx_saved_tenders_status on public.saved_tenders (user_id, status);

NOTIFY pgrst, 'reload schema';
