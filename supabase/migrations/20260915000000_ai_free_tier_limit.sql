-- ==========================================================================
-- Ліміт безкоштовних AI-дій (generate-draft, analyze-documents) — знайдено
-- автономним аудитом 2026-09-15 (мандат: "ціль прибуток"): жодна з трьох
-- флагманських AI-фіч (чернетка заявки, аналіз документів, чат) НЕ мала
-- ЖОДНОГО обмеження, повʼязаного з Pro-підпискою (899₴/міс) — це вже
-- фіксував сам коментар у tender-chat/route.ts ("немає справжнього
-- per-user ліміту"). Тобто платити зараз не було жодного стимулу —
-- Free віддавав 100% продукту. Це найбільша знайдена дірка саме в
-- контексті "ціль прибуток".
--
-- Рішення: облік дій в одній легкій таблиці (identifier — user_id
-- залогіненого або "ip:x.x.x.x" анонімного), перевірка ліміту —
-- в коді (lib/aiUsageLimit.ts), активна Pro-підписка знімає ліміт
-- повністю. Значення ліміту (5/добу) — обережна стартова цифра,
-- легко змінити однією константою, коли буде реальна статистика
-- використання.
-- ==========================================================================
create table if not exists public.ai_feature_usage (
  id uuid primary key default gen_random_uuid(),
  identifier text not null, -- user_id (якщо залогінений) або "ip:x.x.x.x"
  feature text not null, -- 'generate_draft' | 'analyze_documents'
  used_at timestamptz not null default now()
);

create index if not exists ai_feature_usage_identifier_idx on public.ai_feature_usage (identifier, used_at);

alter table public.ai_feature_usage enable row level security;

create policy "Service role can manage ai_feature_usage"
  on public.ai_feature_usage for all
  to service_role
  using (true)
  with check (true);

NOTIFY pgrst, 'reload schema';
