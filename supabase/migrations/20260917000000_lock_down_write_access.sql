-- ==========================================================================
-- Знято публічний запис (і TRUNCATE/TRIGGER!) з основних таблиць даних.
-- Виявлено 2026-09-17: anon/authenticated (публічний ключ, вшитий у
-- браузер) мали ПОВНІ права на tenders/companies/buyers/tender_bids/
-- tender_items/tender_documents/tender_questions — INSERT, UPDATE,
-- DELETE, TRUNCATE (!), TRIGGER (!), REFERENCES. Жоден код сайту не
-- пише в ці таблиці через anon/authenticated (тільки наш
-- scripts/sync-prozorro.ts через service_role) — це був чистий ризик
-- без жодної користі: будь-хто в інтернеті міг видалити/підмінити дані
-- чи створити зловмисний тригер прямим запитом до Supabase.
--
-- Рішення по SELECT (узгоджено з користувачем 2026-09-17, варіант "А"):
-- сирий tender-browsing лишається БЕЗКОШТОВНИМ і публічним — це гачок
-- продукту (людина одразу бачить цікаві тендери), платиться за AI-фічі
-- (уже обмежено — 20260915000000_ai_free_tier_limit.sql) і за
-- Enterprise API (/api/v1/*, api_keys — окремий канал монетизації,
-- поки що взагалі не рекламується на сайті, наступний крок).
--
-- tenders/companies/buyers/tender_bids — SELECT читає фронтенд напряму
-- (перевірено: .from() у tenders/[id], companies/[id], plans, account
-- сторінках) — залишається.
-- tender_items/tender_documents/tender_questions — перевірено: ЖОДЕН
-- фронтенд-запит їх не читає (тільки службові дані для майбутнього
-- AI-аналізу/аутріча) — SELECT теж знімаємо, лишається service_role-only.
-- ==========================================================================

revoke insert, update, delete, truncate, trigger, references
  on public.tenders, public.companies, public.buyers, public.tender_bids
  from anon, authenticated;

revoke all
  on public.tender_items, public.tender_documents, public.tender_questions
  from anon, authenticated;

NOTIFY pgrst, 'reload schema';
