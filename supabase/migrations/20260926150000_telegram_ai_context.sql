-- ==========================================================================
-- ROADMAP-14: AI-асистент у Telegram (наздогнати Zakupivli.Pro/"Закупайко").
-- MVP: користувач тисне "🤖 Запитати в Telegram" на сторінці тендера/лота
-- на сайті → відкриває бота з deep-link (/start ask_<id> чи
-- /start saleask_<id>) → бот запам'ятовує, про який тендер/лот з ним зараз
-- говорить конкретний chat_id, і подальші звичайні текстові повідомлення
-- йдуть як питання в уже існуючий /api/tender-chat чи /api/sale-lot-chat
-- пайплайн (той самий AI, та сама спільна історія tender_chat_messages/
-- sale_lot_chat_messages — Telegram лише ще один "клієнт" того самого чату,
-- не окрема гілка).
--
-- Один активний контекст на chat_id (не список) — досить для MVP, явно
-- перемикається новим deep-link'ом чи кнопкою "❌ Завершити AI-чат".
-- RLS увімкнено БЕЗ жодної policy — доступ лише через service role з
-- вебхука, ні anon, ні authenticated тут нічого не читають і не пишуть.
-- ==========================================================================
create table if not exists public.telegram_ai_context (
  chat_id bigint primary key,
  kind text not null check (kind in ('tender', 'sale_lot')),
  target_id text not null,
  updated_at timestamptz not null default now()
);

alter table public.telegram_ai_context enable row level security;
revoke all on public.telegram_ai_context from anon, authenticated;

NOTIFY pgrst, 'reload schema';
