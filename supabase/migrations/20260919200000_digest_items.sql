-- Тижневий дайджест: користувач власноруч додає конкретний тендер/лот/
-- компанію в список для перегляду — з нотаткою, позначкою "важливе" й
-- вибором, чи слати цей пункт в тижневому email. Окремо від:
-- - saved_tenders/saved_lots (Pipeline) — це воронка заявок (канбан-статус),
--   не список "переглянути пізніше";
-- - company_watches — авто-алерти про НОВУ активність компанії, не
--   збережений список конкретних об'єктів з нотатками.
-- Команда — той самий опційний team_id, що в saved_tenders/saved_lots
-- (nullable = особисте, звичайна команда з team_members = спільне),
-- item лишається персональним, поки власник свідомо не поділиться.
create table if not exists digest_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  team_id uuid references teams(id) on delete set null,
  entity_type text not null check (entity_type in ('tender', 'sale_lot', 'company')),
  entity_id text not null,
  note text,
  is_marked boolean not null default false,
  send_email boolean not null default true,
  -- Понеділок тижня додавання — для групування "історія за тижнями" без
  -- повторного date_trunc на кожен запит з клієнта.
  week_start date not null default (date_trunc('week', now())::date),
  email_sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists digest_items_user_idx on digest_items(user_id);
create index if not exists digest_items_team_idx on digest_items(team_id);
create index if not exists digest_items_week_idx on digest_items(week_start);

alter table digest_items enable row level security;

-- FOR ALL (не окремі FOR SELECT/INSERT/UPDATE/DELETE) — за задокументованим
-- у [[tender-intel-rls-insert-bug]] застереженням: "FOR INSERT ... WITH
-- CHECK" політики в цьому Supabase-проєкті надійно провалюються навіть із
-- WITH CHECK (true). Власник рядка АБО будь-хто із тієї ж команди (team_id)
-- бачить/редагує/видаляє — спільний доступ як у saved_tenders/saved_lots.
drop policy if exists digest_items_owner_or_team on digest_items;
create policy digest_items_owner_or_team on digest_items
  for all
  using (
    user_id = auth.uid()
    or team_id in (select team_id from team_members where user_id = auth.uid())
  )
  with check (
    user_id = auth.uid()
    or team_id in (select team_id from team_members where user_id = auth.uid())
  );

grant select, insert, update, delete on digest_items to authenticated;
