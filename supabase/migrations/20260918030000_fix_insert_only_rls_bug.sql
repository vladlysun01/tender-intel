-- ==========================================================================
-- ВИПРАВЛЕННЯ РЕГРЕСІЇ від 20260918020000: "anyone can subscribe" і
-- "anyone can watch a company" (FOR INSERT ... WITH CHECK) реально НЕ
-- ПРАЦЮВАЛИ — форма підписки на дашборді та стеження за компанією
-- на досьє компанії були б зламані для будь-кого.
--
-- Знайдено глибоким емпіричним дебагом 2026-09-18: у ЦІЙ базі політики
-- "FOR INSERT ... WITH CHECK (...)" (лише INSERT) стабільно кидають
-- "new row violates row-level security policy" НАВІТЬ для тривіального
-- WITH CHECK (true) — перевірено і прямим SQL (SET ROLE/SET LOCAL ROLE
-- в транзакції, як реально працює PostgREST), і реальними HTTP-запитами
-- до PostgREST. Водночас "FOR ALL USING (...) WITH CHECK (...)" з ТІЄЮ
-- Ж умовою — працює бездоганно (перевірено на saved_tenders, чия
-- політика написана саме так із самого початку і жодного разу не
-- ламалась). Причина цієї розбіжності лишається незрозумілою (можливо,
-- платформна особливість цього конкретного Postgres/Supabase проєкту)
-- — ВАЖЛИВО пам'ятати на майбутнє: НІКОЛИ не писати "for insert" окремо,
-- завжди "for all" (навіть якщо логічно потрібен лише insert) або —
-- як тут — обійтись без RLS і чистими GRANT/REVOKE для publicly-
-- insertable таблиць.
--
-- Фікс: той самий надійний grant-based підхід, що вже підтверджено
-- працює для sale_lots (SELECT-only) — тут навпаки, INSERT-only, без
-- жодного SELECT/UPDATE/DELETE для anon/authenticated. RLS для цих двох
-- таблиць вимкнено повністю (обходимо баг), контроль доступу — виключно
-- на рівні GRANT.
-- ==========================================================================

alter table public.email_subscriptions disable row level security;
drop policy if exists "anyone can subscribe" on public.email_subscriptions;
drop policy if exists "service role manages email_subscriptions" on public.email_subscriptions;
revoke all on public.email_subscriptions from anon, authenticated;
grant insert on public.email_subscriptions to anon, authenticated;

alter table public.company_watches disable row level security;
drop policy if exists "anyone can watch a company" on public.company_watches;
drop policy if exists "service role manages company_watches" on public.company_watches;
revoke all on public.company_watches from anon, authenticated;
grant insert on public.company_watches to anon, authenticated;

-- email_alert_log / company_watch_alert_log — жодного доступу для
-- anon/authenticated взагалі (лише service_role, для якого RLS завжди
-- байпаситься — це не зачіпає знайдений баг).
alter table public.email_alert_log disable row level security;
drop policy if exists "service role manages email_alert_log" on public.email_alert_log;
revoke all on public.email_alert_log from anon, authenticated;

alter table public.company_watch_alert_log disable row level security;
drop policy if exists "service role manages company_watch_alert_log" on public.company_watch_alert_log;
revoke all on public.company_watch_alert_log from anon, authenticated;

NOTIFY pgrst, 'reload schema';
