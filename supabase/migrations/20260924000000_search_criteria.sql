-- "Критерії пошуку" в ЛК — фаза 2 дашборду 2.0 (roadmap, 2026-09-24).
-- Окремо від email_subscriptions (та таблиця — анонімна email-розсилка
-- за фільтром, не прив'язана до акаунту й існувала раніше). Ця таблиця
-- керує РОЗУМНИМИ БЛОКАМИ на дашборді (нові тендери за сферою,
-- переторги/плани за критеріями) — тому прив'язана до user_id/team_id,
-- як digest_items, а не до голого email.
--
-- team_id NULL — особистий критерій (бачить лише user_id). team_id
-- заданий — спільний критерій команди (бачать і редагують усі учасники
-- команди, незалежно хто створив — той самий принцип, що дозволяє
-- команді працювати над спільними критеріями, а не лише власними).
create table if not exists search_criteria (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  team_id uuid references teams(id) on delete cascade,
  label text not null, -- людська назва критерію в списку, напр. "Паливо для шкіл"
  category text,
  cpv_prefix text,
  region text,
  buyer_type text,
  min_value numeric,
  max_value numeric,
  deadline_days int, -- "дедлайн подачі не пізніше ніж через N днів"
  keywords text,
  created_at timestamptz not null default now()
);

create index if not exists search_criteria_user_idx on search_criteria (user_id);
create index if not exists search_criteria_team_idx on search_criteria (team_id) where team_id is not null;

alter table search_criteria enable row level security;

-- FOR ALL (не окремо FOR INSERT) — за пам'яткою проєкту: голі
-- "FOR INSERT ... WITH CHECK" ненадійно провалюються в цьому проєкті.
-- USING/WITH CHECK однакові навмисно: і читати, і писати можна те, що
-- твоє особисто, або спільне з командою — не лише "своє за user_id",
-- щоб будь-який учасник команди міг редагувати спільний критерій,
-- навіть створений іншим учасником.
create policy "search_criteria_owner_or_team" on search_criteria
  for all
  using (
    user_id = auth.uid()
    or (team_id is not null and team_id in (select team_id from team_members where user_id = auth.uid()))
  )
  with check (
    user_id = auth.uid()
    or (team_id is not null and team_id in (select team_id from team_members where user_id = auth.uid()))
  );

grant select, insert, update, delete on search_criteria to authenticated;
