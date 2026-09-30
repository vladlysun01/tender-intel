-- ==========================================================================
-- "Webhook-сповіщення для Enterprise" v1 (2026-09-30, ROADMAP-18, ідея №4,
-- схвалена користувачем: "можеш робити зараз").
--
-- Не нова таблиця/канал — розширення вже наявного й уже робочого
-- пайплайна email_subscriptions (той самий, що вже шле email і Telegram
-- через scripts/check-alerts.ts), просто ще один канал доставки.
--
-- user_id — САМЕ ДЛЯ ЦІЄЇ фічі (у email_subscriptions його раніше не
-- було, рядки матчились лише по email, без FK — конвенція анонімних
-- форм підписки). Тут потрібен, щоб на send-time можна було
-- перевірити, чи власник рядка й ДОСІ на Enterprise (а не тільки на
-- момент, коли вперше зберіг webhook_url) — без цього хтось, хто
-- downgrade'ivsya з Enterprise, продовжував би отримувати вебхуки
-- назавжди.
-- ==========================================================================

alter table email_subscriptions add column if not exists webhook_url text;
alter table email_subscriptions add column if not exists user_id uuid references auth.users(id) on delete set null;
