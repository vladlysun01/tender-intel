-- ==========================================================================
-- Виправлення реальної помилки check-alerts.ts (2026-10-02, знайдено в
-- gh run view 37012310173): Postgres statement timeout (57014) на
-- fetchMatchingTenders для підписки з cpv_prefix="72".
--
-- Дві причини:
-- 1) tenders.date_published взагалі не мав індексу (лише date_modified) —
--    .gte("date_published", since).order("date_published").limit(50) на
--    141К+ рядках робив повний скан+сортування щоразу.
-- 2) idx_tenders_cpv — звичайний btree, не підтримує ефективний LIKE
--    'prefix%' без text_pattern_ops (залежить від локалі бази) — запит
--    .like("cpv_code", "72%") теж міг не користуватись індексом.
--
-- Обидва індекси невеликі (дата + текстове поле на 141К рядків, не нова
-- таблиця) — не ризик для квоти бази (402/500 МБ), на відміну від
-- повторного ввімкнення синку, який навмисно лишається вимкненим.
-- ==========================================================================

create index if not exists idx_tenders_date_published on tenders (date_published);
create index if not exists idx_tenders_cpv_pattern on tenders (cpv_code text_pattern_ops);
