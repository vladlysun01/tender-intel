-- Лівер 9 (нічна сесія 25.09) — Telegram-бот сповіщень за критеріями.
-- Реюзаємо вже робочу email_subscriptions + check-alerts.ts cron (не
-- окрема паралельна система): telegram_chat_id — другий, незалежний від
-- email канал доставки на тому самому рядку підписки. Той самий принцип,
-- що вже довів себе цієї ночі (розширення існуючого замість дублювання).
alter table email_subscriptions alter column email drop not null;
alter table email_subscriptions add column if not exists telegram_chat_id bigint;

-- Принаймні один канал доставки має бути заданий на рядку.
alter table email_subscriptions drop constraint if exists email_subscriptions_channel_check;
alter table email_subscriptions add constraint email_subscriptions_channel_check
  check (email is not null or telegram_chat_id is not null);

create index if not exists idx_email_subscriptions_telegram_chat_id
  on email_subscriptions (telegram_chat_id) where telegram_chat_id is not null;

-- cpv_prefix — колонка існувала й раніше, але check-alerts.ts її ніколи
-- не читав (лише точний "category", надто гранулярний — сотні різних
-- значень, непридатний для клавіатури в Telegram). Бот пише саме сюди
-- (той самий довідник CPV_DIVISIONS, що вже на /category), тож
-- fetchMatchingTenders() у check-alerts.ts тепер враховує й це поле.

NOTIFY pgrst, 'reload schema';
