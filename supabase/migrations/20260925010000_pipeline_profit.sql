-- "Мій конвеєр" переїжджає в ЛК (2026-09-25, запит користувача) — картка
-- тендера тепер може показувати позначку "можливий прибуток" одразу
-- після того, як користувач порахував його на калькуляторі. Поля на
-- saved_tenders (не окрема таблиця — один розрахунок на картку
-- конвеєра, той самий принцип, що вже є в status/status_updated_at).
--
-- НЕ платіжне поле (на відміну від credits/subscription_tier) — власна
-- бізнес-математика користувача про свою ставку, тому без column-level
-- лок-дауну: той самий широкий грант, що вже є на status, підходить.
alter table saved_tenders add column if not exists calculated_profit numeric;
alter table saved_tenders add column if not exists calculated_margin_pct numeric;
alter table saved_tenders add column if not exists calculated_at timestamptz;

NOTIFY pgrst, 'reload schema';
