-- Конвеєр лотів переїжджає у ЛК (2026-09-25, запит користувача: "те ж
-- саме з конвеєром у продажах потрібно зробити") — той самий бейдж
-- "можливий прибуток" на картці, що вже є в тендерному конвеєрі
-- (saved_tenders.calculated_profit/margin), тепер і для saved_lots.
alter table saved_lots add column if not exists calculated_profit numeric;
alter table saved_lots add column if not exists calculated_margin_pct numeric;
alter table saved_lots add column if not exists calculated_at timestamptz;

NOTIFY pgrst, 'reload schema';
