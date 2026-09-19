-- Лічильник "AI-дій сьогодні" у кабінеті (2026-09-19, аудит /account) —
-- раніше ai_feature_usage мала лише service-role політику, клієнт не міг
-- прочитати навіть власне використання. Вузька SELECT-політика за
-- identifier (те саме значення, що пише lib/aiUsageLimit.ts — user_id для
-- залогінених) — жодних чужих рядків не видно.
create policy "users view own ai usage" on ai_feature_usage
  for select using (identifier = auth.uid()::text);
