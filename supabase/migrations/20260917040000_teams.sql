-- ==========================================================================
-- Команди — спільний Bid Pipeline на кількох користувачів. До цього все
-- було прив'язано лише до auth.uid() (навіть tender_notes спеціально
-- закрили від чужих очей раніше) — тепер додається саме той "командний
-- тариф", про який писали в коментарі до 20260906060000.
--
-- Модель навмисно проста: одна команда може мати кількох членів,
-- користувач може бути в кількох командах (не обмежуємо штучно), але UI
-- на першому етапі веде лише з однією "активною" командою за раз.
-- Запрошення — по email з токеном (лист через Resend), не "почекати,
-- поки він сам зареєструється з тим самим email".
-- ==========================================================================

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid references public.teams(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  role text not null default 'member', -- 'owner' | 'member'
  created_at timestamptz not null default now(),
  unique (team_id, user_id)
);
create index if not exists idx_team_members_user on public.team_members (user_id);
create index if not exists idx_team_members_team on public.team_members (team_id);

create table if not exists public.team_invites (
  id uuid primary key default gen_random_uuid(),
  team_id uuid references public.teams(id) on delete cascade,
  email text not null,
  token uuid not null default gen_random_uuid(),
  status text not null default 'pending', -- 'pending' | 'accepted' | 'revoked'
  invited_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  accepted_at timestamptz
);
create unique index if not exists idx_team_invites_token on public.team_invites (token);
create index if not exists idx_team_invites_email on public.team_invites (email);

alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.team_invites enable row level security;

-- teams: бачать і керують ті, хто вже в команді (не тільки owner —
-- редагувати назву команди зручно й звичайному member, видаляти команду
-- лишаємо тільки owner на рівні API, не RLS, щоб не ускладнювати політику).
create policy "team members can view their team" on public.teams
  for select using (id in (select team_id from public.team_members where user_id = auth.uid()));
create policy "owner can update team" on public.teams
  for update using (owner_id = auth.uid());
create policy "authenticated can create team" on public.teams
  for insert with check (owner_id = auth.uid());
create policy "owner can delete team" on public.teams
  for delete using (owner_id = auth.uid());

-- team_members: бачать усі учасники своєї команди (щоб побачити колег),
-- вставляти/видаляти — тільки через service-role API (запрошення
-- перевіряються на бекенді), тому тут лише select-політика для клієнта.
create policy "team members can view team roster" on public.team_members
  for select using (team_id in (select team_id from public.team_members tm where tm.user_id = auth.uid()));

-- team_invites: власник команди бачить свої запрошення (щоб показати
-- список "кого запросили"). Вставка/прийняття — через service-role API.
create policy "owner can view team invites" on public.team_invites
  for select using (team_id in (select id from public.teams where owner_id = auth.uid()));

-- ==========================================================================
-- Спільний Bid Pipeline: saved_tenders тепер може належати команді, а не
-- лише одному user_id. team_id NULL — особистий запис, як і раніше.
-- ==========================================================================
alter table public.saved_tenders
  add column if not exists team_id uuid references public.teams(id) on delete set null;

drop policy if exists "users manage own saved_tenders" on public.saved_tenders;
create policy "users manage own or team saved_tenders" on public.saved_tenders
  for all
  using (
    auth.uid() = user_id
    or team_id in (select team_id from public.team_members where user_id = auth.uid())
  )
  with check (
    auth.uid() = user_id
    or team_id in (select team_id from public.team_members where user_id = auth.uid())
  );

NOTIFY pgrst, 'reload schema';
