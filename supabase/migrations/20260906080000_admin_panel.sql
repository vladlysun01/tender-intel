-- ==========================================================================
-- Адмінка (лише для розробника). Дві речі:
--
-- 1. БЕЗПЕКА: outreach_contacts (email/телефон компаній для холодного
--    аутріч) не мала RLS — той самий патерн діри, що був у api_keys.
--    Це внутрішні маркетингові дані, не для очей звичайних клієнтів.
--    Закриваємо: RLS без policy = лише service role (наш /api/admin/*).
--
-- 2. Вебхук на нову реєстрацію — щоб бачити нових клієнтів одразу поштою,
--    а не заходити щоразу в адмінку перевіряти. pg_net (стандартне
--    розширення Supabase) робить АСИНХРОННИЙ HTTP-запит, не блокуючи саму
--    реєстрацію користувача, якщо наш ендпоінт раптом недоступний.
-- ==========================================================================
alter table outreach_contacts enable row level security;

create extension if not exists pg_net;

create or replace function notify_admin_new_signup()
returns trigger
language plpgsql
security definer
as $$
begin
  perform net.http_post(
    url := current_setting('app.settings.admin_webhook_url', true),
    body := jsonb_build_object('email', new.email, 'user_id', new.id::text, 'created_at', new.created_at),
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-admin-webhook-secret', current_setting('app.settings.admin_webhook_secret', true)
    )
  );
  return new;
exception when others then
  -- Якщо налаштування секрету/URL ще не виставлені (before setup) —
  -- НЕ ламаємо реєстрацію користувача через це, просто пропускаємо.
  return new;
end;
$$;

drop trigger if exists trg_notify_admin_new_signup on auth.users;
create trigger trg_notify_admin_new_signup
  after insert on auth.users
  for each row execute function notify_admin_new_signup();
