-- ==========================================================================
-- Виправлення grant_trial_subscription() (2026-10-01) — перша версія
-- тихо не спрацьовувала: тестова реєстрація (auth.admin.createUser) не
-- створювала рядок у subscriptions, і exception-перехоплювач це ховав.
-- Зняв перехоплювач тимчасово для діагностики — тоді реєстрація взагалі
-- падала з 500, підтвердивши, що INSERT усередині дійсно кидав помилку.
--
-- Причина: на відміну від сусіднього handle_new_user() (той самий
-- тригер on_auth_user_created, уже працює), моя функція НЕ фіксувала
-- search_path. SECURITY DEFINER-функція виконується в контексті виклику
-- (тут — внутрішній процес GoTrue, що вставляє рядок в auth.users), і
-- без явного SET search_path некваліфіковане "subscriptions" могло не
-- резолвитись у public.subscriptions. Схемою кваліфікуємо явно i
-- фіксуємо search_path — той самий підхід, що в handle_new_user().
-- ==========================================================================

create or replace function grant_trial_subscription()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  insert into public.subscriptions (user_id, plan, status, provider, current_period_end)
  values (new.id, 'pro', 'trialing', 'trial', now() + interval '7 days');
  return new;
exception when others then
  return new;
end;
$$;
