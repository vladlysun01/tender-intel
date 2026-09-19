-- Enterprise self-service: автоматична видача API-ключа після оплати
-- (2026-09-19, за проханням користувача) — раніше ключ видавався вручну
-- через SQL Editor (ROADMAP-05), тепер вебхук WayForPay сам створює
-- запис при першому успішному Enterprise-платежі.
--
-- user_id зв'язує ключ з акаунтом, щоб власник бачив його на /account
-- (звичайний авторизований select через RLS, як і всюди в проєкті) —
-- РЛС-політика лише SELECT за своїм user_id; INSERT/UPDATE лишається
-- виключно через service role (вебхук), жодної політики на запис
-- навмисно немає.
alter table api_keys add column if not exists user_id uuid references auth.users(id) on delete set null;
create index if not exists idx_api_keys_user_id on api_keys(user_id);

drop policy if exists "users view own api key" on api_keys;
create policy "users view own api key" on api_keys
  for select using (auth.uid() = user_id);
