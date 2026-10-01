-- ==========================================================================
-- 7-денний безкоштовний Pro-трайл при реєстрації (2026-10-01, конкурентний
-- аналіз показав, що Влучно (vluchno.trade) дає такий трайл, а наш Basic
-- лишається урізаним назавжди — слабший тригер конверсії). Користувач:
-- "2 так можем зробити семеденний про провіримо як цу працює".
--
-- Той самий патерн, що notify_admin_new_signup() (trg_notify_admin_new_signup,
-- 20260906080000_admin_panel.sql) — тригер на auth.users покриває УСІ
-- способи реєстрації (email/password і Google OAuth) одним кодом, не
-- потребує змін у кожному фронтенд-флоу реєстрації окремо.
--
-- status='trialing' (не 'active'!) — свідомо ОКРЕМИЙ статус від реальної
-- оплаченої підписки: /account не повинен показувати кнопку "Скасувати
-- підписку" (там нема чого скасовувати через платіжного провайдера, це не
-- реальна оплата), а lib/getUserPlan.ts/lib/aiUsageLimit.ts явно
-- перевіряють current_period_end, тому трайл сам "вимикається" через 7 днів
-- без жодної додаткової дії чи крону.
-- ==========================================================================

create or replace function grant_trial_subscription()
returns trigger
language plpgsql
security definer
as $$
begin
  insert into subscriptions (user_id, plan, status, provider, current_period_end)
  values (new.id, 'pro', 'trialing', 'trial', now() + interval '7 days');
  return new;
exception when others then
  -- Та сама конвенція, що в notify_admin_new_signup() — збій тут НЕ
  -- повинен ламати саму реєстрацію користувача.
  return new;
end;
$$;

drop trigger if exists trg_grant_trial_subscription on auth.users;
create trigger trg_grant_trial_subscription
  after insert on auth.users
  for each row execute function grant_trial_subscription();
