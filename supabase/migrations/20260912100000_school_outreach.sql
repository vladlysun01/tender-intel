-- ==========================================================================
-- Журнал холодної розсилки школам (пропозиція TeacherPlan AI) з
-- адмінської сторінки /admin/schools. Окремо від outreach_contacts
-- (та таблиця прив'язана до companies-учасників тендерів, інша мета —
-- аутріч постачальників; тут — buyers-замовники, аутріч шкіл).
--
-- Лист листа НЕ зберігаємо тут (текст редагується щоразу на сторінці) —
-- тільки факт і результат відправки, щоб не слати одній школі двічі
-- випадково і бачити статистику.
-- ==========================================================================
create table if not exists public.school_outreach_log (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid references public.buyers(id) on delete cascade,
  email text not null,
  status text not null default 'sent', -- sent | failed
  error text,
  sent_at timestamptz not null default now()
);

create index if not exists school_outreach_log_buyer_idx on public.school_outreach_log (buyer_id);
create index if not exists school_outreach_log_status_idx on public.school_outreach_log (status);

alter table public.school_outreach_log enable row level security;

-- Публічного доступу нема взагалі — тільки service role з /api/admin/schools.
create policy "Service role can manage school outreach log"
  on public.school_outreach_log for all
  to service_role
  using (true)
  with check (true);

NOTIFY pgrst, 'reload schema';
