-- ==========================================================================
-- ROADMAP-05: API-тариф для enterprise.
--
-- БЕЗПЕКА: api_keys була без RLS відтоді, як зʼявилась у схемі — тобто
-- читабельна (і, найімовірніше, записувана) через публічний anon-ключ,
-- який лежить прямо в бандлі фронтенду. Ключі клієнтів там і зберігаються.
-- Закриваємо: RLS без жодної policy = anon/authenticated не бачать
-- нічого, лише service role (наші API-роути) має доступ.
-- ==========================================================================
alter table api_keys enable row level security;

-- ==========================================================================
-- Лог запитів для денного рейт-ліміту по тарифу (basic/pro/enterprise).
-- requests_count у api_keys лишається як лічильник ЗАГАЛОМ (для показу
-- клієнту), а цей лог — ковзне вікно 24 год для самого ліміту.
-- ==========================================================================
create table api_request_log (
  id uuid primary key default gen_random_uuid(),
  api_key_id uuid references api_keys(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index idx_api_request_log_key_time on api_request_log (api_key_id, created_at);

alter table api_request_log enable row level security;
-- Без жодної policy — лише service role, як і api_keys.
