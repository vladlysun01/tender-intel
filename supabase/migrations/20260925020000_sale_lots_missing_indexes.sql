-- Реальний баг, знайдений користувачем 2026-09-25: "Досьє продавця"
-- (/sales/companies) показувала лише поле пошуку, без жодного рядка.
-- get_distinct_sale_sellers() виконувалась 11 секунд (Seq Scan на 128К
-- рядків sale_lots, групування за seller_edrpou) — і впиралась у
-- statement timeout PostgREST (помилка 57014), хоча напряму через
-- service-role з'єднання відпрацьовувала (тому баг непомітний при
-- прямих SQL-перевірках). Причина — на sale_lots узагалі не було
-- індексу на seller_edrpou, хоча region/status/selling_method вже
-- проіндексовані. bidder_edrpou на sale_lot_bids — та сама діра,
-- зачіпає get_sale_entity_dossier() (сторінка одного продавця).
create index if not exists idx_sale_lots_seller_edrpou on public.sale_lots (seller_edrpou);
create index if not exists idx_sale_lot_bids_bidder_edrpou on public.sale_lot_bids (bidder_edrpou);
