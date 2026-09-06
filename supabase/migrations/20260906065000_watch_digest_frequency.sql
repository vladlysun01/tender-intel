-- ==========================================================================
-- Дайджест-режим (instant/weekly) для стеження за компаніями-конкурентами —
-- той самий патерн, що вже є в email_subscriptions, просто company_watches
-- його ніколи не отримувала (завжди слала миттєво).
-- ==========================================================================
alter table company_watches add column if not exists frequency text not null default 'instant'; -- 'instant' | 'weekly'
alter table company_watches add column if not exists last_digest_sent_at timestamptz;
