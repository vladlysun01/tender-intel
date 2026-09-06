-- ==========================================================================
-- ALTER DATABASE ... SET заборонений на керованому Postgres Supabase
-- (немає прав) — переробляємо на звичайну таблицю замість системних
-- налаштувань. app_config без жодної RLS-policy — лише service role і
-- SECURITY DEFINER функції нижче можуть її читати.
-- ==========================================================================
create table if not exists app_config (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table app_config enable row level security;

create or replace function notify_admin_new_signup()
returns trigger
language plpgsql
security definer
as $$
declare
  webhook_url text;
  webhook_secret text;
begin
  select value into webhook_url from app_config where key = 'admin_webhook_url';
  select value into webhook_secret from app_config where key = 'admin_webhook_secret';
  if webhook_url is null then
    return new; -- вебхук ще не налаштований — тихо пропускаємо
  end if;

  perform net.http_post(
    url := webhook_url,
    body := jsonb_build_object('email', new.email, 'user_id', new.id::text, 'created_at', new.created_at),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-admin-webhook-secret', webhook_secret)
  );
  return new;
exception when others then
  -- Мережева похибка тут НЕ повинна ламати саму реєстрацію користувача.
  return new;
end;
$$;
