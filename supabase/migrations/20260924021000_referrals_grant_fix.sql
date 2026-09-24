-- ФІКС попередньої міграції (20260924020000_referrals.sql), знайдений
-- одразу живим тестом: "revoke insert/update (referral_code,
-- referred_by) on user_profiles from authenticated" був НО-ОП, бо
-- user_profiles мала табличний GRANT ALL для authenticated — column-
-- level REVOKE над табличним GRANT нічого не прибирає (той самий урок,
-- що вже задокументований у пам'яті проєкту після
-- 20260914000000_restrict_buyer_contacts.sql, і сам тут же наступив на
-- ті самі граблі). Підтверджено експлойтом: PATCH referral_code="HACKED1"
-- пройшов з HTTP 200 навіть після "revoke".
--
-- Правильний порядок: спершу REVOKE усієї таблиці, потім GRANT назад
-- лише безпечними колонками.
revoke insert, update on public.user_profiles from authenticated;
grant insert (id, company_name, created_at) on public.user_profiles to authenticated;
grant update (company_name, created_at) on public.user_profiles to authenticated;

NOTIFY pgrst, 'reload schema';
