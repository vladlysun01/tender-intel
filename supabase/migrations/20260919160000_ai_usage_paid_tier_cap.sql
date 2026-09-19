-- Реальний ризик, знайдений користувачем 2026-09-19: Pro/Enterprise-підписка
-- знімала ліміт AI-дій ПОВНІСТЮ (жодної стелі) і навіть не логувала
-- використання в ai_feature_usage — нуль видимості, скрипт міг би
-- нагенерувати тисячі викликів на добу під одним акаунтом, і ми дізнались
-- би про це лише з рахунку від Gemini наприкінці місяця.
--
-- tier — щоб бачити (і за потреби окремо обмежувати) використання по
-- тарифу: 'free' | 'pro' | 'enterprise'.
alter table ai_feature_usage add column if not exists tier text not null default 'free';
create index if not exists idx_ai_feature_usage_identifier_used_at on ai_feature_usage(identifier, used_at);
