-- ==========================================================================
-- КРИТИЧНИЙ ФІКС (2026-10-04, знайдено під час живого тесту хрестика
-- "Рекомендовано для вас"): user_profiles мав RLS policy "users manage
-- own profile" (FOR ALL USING auth.uid()=id) — правильну за формою — але
-- РОЛЬ authenticated НІКОЛИ не мала табличного GRANT INSERT/UPDATE
-- взагалі. RLS лише звужує доступ ПІСЛЯ табличного гранту — без самого
-- гранту INSERT/UPDATE жоден залогінений користувач не міг зберегти
-- user_profiles напряму з клієнта (підтверджено прямим REST-викликом
-- справжнім JWT: "permission denied for table user_profiles").
--
-- Це означає, що "Зберегти" на company_name/company_edrpou в /account
-- (app/(app)/account/page.tsx saveProfile, клієнтський upsert) МОВЧКИ НЕ
-- ПРАЦЮВАВ для жодного користувача — не лише нове hide_recommended_tenders.
--
-- Побічно: anon мав і INSERT, і UPDATE (неочікувано, RLS все одно блокує
-- практично, бо auth.uid() для anon — NULL ≠ id, але це мертвий/зайвий
-- грант) — прибираємо для чистоти, не через реальну загрозу.
-- ==========================================================================

revoke insert, update on user_profiles from anon;
grant insert, update on user_profiles to authenticated;
