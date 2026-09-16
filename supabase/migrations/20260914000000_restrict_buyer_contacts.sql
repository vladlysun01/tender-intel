-- ==========================================================================
-- ФІКС: contact_name/contact_email/contact_phone на buyers були відкриті
-- для публічного anon-ключа (той самий ключ, що вшитий у клієнтський
-- бандл сайту — NEXT_PUBLIC_SUPABASE_ANON_KEY). Виявлено 2026-09-14:
-- будь-хто міг одним запитом на PostgREST витягти email/телефон УСІХ
-- ~940 шкіл (і будь-яких інших замовників) в обхід нашого власного
-- /admin/schools-outreach.
--
-- ПЕРША СПРОБА (не спрацювала, залишено як урок): голий
-- `revoke select (contact_name, contact_email, contact_phone) on buyers
-- from anon, authenticated` НІЧОГО не змінював — перевірено 2026-09-17
-- напряму через прямий Postgres-конект: anon/authenticated мали
-- ТАБЛИЧНИЙ (не колонковий) ACL `arwdDxtm` — GRANT SELECT ЦІЛОЇ таблиці.
-- Postgres не дозволяє "вирізати" колонку з table-level гранту через
-- REVOKE SELECT (col) — це прибирає лише окремий КОЛОНКОВИЙ грант,
-- якого тут не було, тож REVOKE був no-op (без помилки, просто нічого
-- не робив). Підтверджено: одразу після "успішного" REVOKE
-- information_schema.column_privileges і далі показував anon SELECT.
--
-- РОБОЧИЙ ФІКС: спочатку зняти SELECT на рівні всієї таблиці, потім
-- видати SELECT заново, але вже явним списком лише безпечних колонок.
-- INSERT/UPDATE/DELETE/REFERENCES на anon/authenticated свідомо НЕ
-- чіпаємо тут (це окреме, ширше питання — buyers/tenders/companies
-- взагалі без RLS, задокументовано окремо, потребує рішення щодо
-- бізнес-моделі перед зміною).
-- ==========================================================================
revoke select on public.buyers from anon, authenticated;
grant select (id, edrpou, name, region, buyer_type, created_at, street_address, locality, postal_code)
  on public.buyers to anon, authenticated;

NOTIFY pgrst, 'reload schema';
