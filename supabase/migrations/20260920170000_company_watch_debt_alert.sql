-- Той самий принцип, що edr_alert_sent_at (20260920150000) — сповіщення
-- про появу компанії у Реєстрі боржників (debtor_records), окремий
-- прапорець "уже сповіщено", щоб не дублювати щотижня.
alter table company_watches add column if not exists debt_alert_sent_at timestamptz;
