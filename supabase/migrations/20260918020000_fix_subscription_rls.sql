-- ==========================================================================
-- ФІКС: email_subscriptions/email_alert_log/company_watches/
-- company_watch_alert_log НІКОЛИ не мали RLS від самого початку проєкту
-- (20260904175759_initial_schema.sql) — повний anon CRUD. Зараз таблиці
-- порожні (0 рядків на email_subscriptions), тож шкоди ще нема, але
-- будь-хто міг би читати email усіх підписників, видаляти чужі підписки
-- чи підписувати чужі email на розсилку без їхньої згоди. Знайдено
-- автономним аудитом безпеки 2026-09-18.
--
-- Клієнт реально робить лише INSERT (форма підписки на дашборді/
-- досьє компанії, перевірено — жодного .select()/.update()/.delete() з
-- цих таблиць у коді) — тому публічний INSERT лишається, решта операцій
-- (читати список, надсилати листи, чистити лог) — тільки service_role.
-- ==========================================================================

alter table public.email_subscriptions enable row level security;
alter table public.email_alert_log enable row level security;
alter table public.company_watches enable row level security;
alter table public.company_watch_alert_log enable row level security;

create policy "anyone can subscribe" on public.email_subscriptions
  for insert to anon, authenticated with check (true);
create policy "service role manages email_subscriptions" on public.email_subscriptions
  for all to service_role using (true) with check (true);

create policy "anyone can watch a company" on public.company_watches
  for insert to anon, authenticated with check (true);
create policy "service role manages company_watches" on public.company_watches
  for all to service_role using (true) with check (true);

create policy "service role manages email_alert_log" on public.email_alert_log
  for all to service_role using (true) with check (true);
create policy "service role manages company_watch_alert_log" on public.company_watch_alert_log
  for all to service_role using (true) with check (true);

NOTIFY pgrst, 'reload schema';
