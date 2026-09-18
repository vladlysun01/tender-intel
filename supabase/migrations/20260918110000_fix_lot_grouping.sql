-- ==========================================================================
-- Виправлення реальної помилки: раніше вважали, що Prozorro.Продажі має
-- поле "previousAuctionId" на записі лота — цього поля НІКОЛИ не було
-- (перевірено 2026-09-18 напряму на сирих записах, previous_auction_id
-- всі 24751 рядків мовчки NULL). Реальний механізм повторних виставків —
-- поле "lotId" (стабільний ідентифікатор ФІЗИЧНОГО активу, спільний для
-- всіх спроб продажу) + "tenderAttempts" (номер спроби). _id/auctionId
-- натомість міняються з кожною новою спробою.
-- ==========================================================================
alter table public.sale_lots
  add column if not exists lot_group_id text,
  add column if not exists attempt_number int;

create index if not exists idx_sale_lots_lot_group on public.sale_lots (lot_group_id);

NOTIFY pgrst, 'reload schema';
