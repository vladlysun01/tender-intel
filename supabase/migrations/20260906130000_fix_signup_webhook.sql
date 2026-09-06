-- ==========================================================================
-- Виправлення notify_admin_new_signup(): версія через app_config (попередня
-- міграція) НЕ спрацьовувала — RLS на app_config (без жодної policy)
-- блокував читання значень навіть із SECURITY DEFINER всередині тригера на
-- auth.users (виконавчий контекст GoTrue, судячи з усього, не має bypassrls
-- для цієї функції). Перевірено: net.http_post узагалі не викликався
-- (net._http_response лишалась порожньою після реальної реєстрації).
--
-- Рішення — прибрати залежність від таблиці з RLS узагалі: URL і секрет
-- просто константи в тілі функції. URL не секретний (це наш публічний API).
-- СЕКРЕТ у цьому файлі — ПЛЕЙСХОЛДЕР, не справжнє значення (не комітимо
-- реальний секрет у git) — підстав своє значення нижче й виконай ОДИН РАЗ
-- у SQL Editor після цієї міграції, якщо розгортаєш це на новому проєкті.
-- У поточному проді (uacgeskndoaycxjuewhk) правильне значення вже стоїть,
-- застосоване напряму через Management API, перевірено наскрізним тестом
-- (реєстрація -> вебхук -> 200 OK).
-- ==========================================================================
create or replace function notify_admin_new_signup()
returns trigger
language plpgsql
security definer
as $$
declare
  webhook_url text := 'https://tender-intel-blue.vercel.app/api/admin/notify-signup';
  webhook_secret text := 'ЗАМІНИ_НА_РЕАЛЬНИЙ_ADMIN_WEBHOOK_SECRET'; -- має збігатись зі значенням ADMIN_WEBHOOK_SECRET на Vercel
begin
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

-- app_config таблиця лишається (може знадобитись для іншого налаштування
-- пізніше), просто ця функція більше на неї не покладається.
