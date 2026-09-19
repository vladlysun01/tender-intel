-- Реальні токени Anthropic (usage.input_tokens/output_tokens) на кожну
-- AI-дію — щоб в адмінці бачити, скільки фактично спалюється, а не тільки
-- кількість дій. Раніше callClaude() ці числа просто відкидав.
alter table ai_feature_usage add column if not exists input_tokens integer;
alter table ai_feature_usage add column if not exists output_tokens integer;
