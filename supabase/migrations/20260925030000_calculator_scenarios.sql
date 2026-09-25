-- Калькулятор — "нотатки"/сценарії (2026-09-25, запит користувача):
-- "зайшов порахував банани, зробив нотатку, зберіг рахунок — висить
-- маленьким віконечком, можна кілька разів прикидувати маржу й
-- зберігати суми, щоб потім не рахувати заново". Не привʼязано до
-- конкретного тендера/лота (та функція вже є — pipelineItemId +
-- saved_tenders.calculated_profit) — це довільні "what-if" прикидки
-- користувача під власною назвою.
create table if not exists calculator_scenarios (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null,
  bid_amount numeric not null,
  cost_items jsonb not null default '[]',
  logistics_pct numeric not null default 0,
  bank_fee_pct numeric not null default 0,
  penalty_risk_pct numeric not null default 0,
  tax_basis text not null default 'revenue',
  tax_pct numeric not null default 0,
  net_profit numeric not null,
  margin_pct numeric not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_calculator_scenarios_user on calculator_scenarios (user_id);

alter table calculator_scenarios enable row level security;

-- Не платіжне/системне поле — власні чернетки розрахунків користувача,
-- звичайний "своє бачить і редагує сам" патерн (як saved_tenders).
create policy "users manage own calculator scenarios" on calculator_scenarios
  for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update, delete on calculator_scenarios to authenticated;

NOTIFY pgrst, 'reload schema';
