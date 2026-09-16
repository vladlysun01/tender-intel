-- ==========================================================================
-- Мінімальна аналітика лійки — той самий підхід, що й у TeacherPlan
-- (2026-09-17, той самий аудит "чому люди не пробують продукт"). До
-- цього тут теж не було жодної аналітики.
-- ==========================================================================
create table if not exists public.funnel_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  event text not null,
  meta jsonb,
  created_at timestamptz not null default now()
);

create index if not exists funnel_events_user_idx on public.funnel_events (user_id);
create index if not exists funnel_events_event_idx on public.funnel_events (event, created_at);

alter table public.funnel_events enable row level security;

create policy "Service role can manage funnel_events"
  on public.funnel_events for all
  to service_role
  using (true)
  with check (true);

NOTIFY pgrst, 'reload schema';
