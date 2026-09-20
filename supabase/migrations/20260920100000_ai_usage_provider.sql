-- Free-тариф переходить на Gemini Flash (дешевше), Pro/Enterprise
-- лишаються на Claude Haiku 4.5 (2026-09-20) — без цього поля адмінка
-- не змогла б порахувати вартість правильно, бо ціна за токен різна.
alter table ai_feature_usage add column if not exists provider text;
