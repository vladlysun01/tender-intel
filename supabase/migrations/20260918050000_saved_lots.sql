-- ==========================================================================
-- Bid Pipeline для лотів Prozorro.Продажі — той самий канбан, що вже є
-- для тендерів (saved_tenders/status/team_id), паралельна таблиця
-- замість спільної, бо lot_id посилається на іншу батьківську таблицю
-- (sale_lots, не tenders) і FK на дві різні таблиці в одній колонці
-- неможливий.
--
-- RLS одразу "FOR ALL USING(...) WITH CHECK(...)" — за
-- [[tender-intel-rls-insert-bug]] це єдина надійна форма в цьому проєкті;
-- той самий вираз, що вже перевірений на saved_tenders (20260917040000).
-- ==========================================================================

create table if not exists public.saved_lots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  lot_id text references public.sale_lots(id) on delete cascade,
  team_id uuid references public.teams(id) on delete set null,
  status text not null default 'saved',
  -- 'saved' | 'reviewing' | 'preparing' | 'submitted' | 'won' | 'lost' | 'withdrawn'
  status_updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (user_id, lot_id)
);

create index if not exists idx_saved_lots_user on public.saved_lots (user_id, status);
create index if not exists idx_saved_lots_team on public.saved_lots (team_id);

alter table public.saved_lots enable row level security;
create policy "users manage own or team saved_lots" on public.saved_lots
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
