-- ==========================================================================
-- ROADMAP-06: Особистий кабінет клієнта — "обрані" тендери переносимо з
-- localStorage (лише в браузері) у акаунт, щоб бачити з будь-якого
-- пристрою. ai_bid_drafts/subscriptions уже є в схемі (з першої міграції),
-- просто досі ніде не використовувались — авторизації не було.
-- ==========================================================================
create table saved_tenders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  tender_id text references tenders(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, tender_id)
);
create index idx_saved_tenders_user on saved_tenders (user_id);

alter table saved_tenders enable row level security;
create policy "users manage own saved_tenders" on saved_tenders
  for all using (auth.uid() = user_id);
