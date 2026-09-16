-- ==========================================================================
-- Заявки на доступ до Enterprise API (/api/v1/*) з лендінгу — окремо від
-- api_keys (той видається вручну через SQL Editor ПІСЛЯ того, як
-- домовились). Ця таблиця — просто вхідний потік лідів, щоб не губити
-- інтерес у mailto-посиланні.
-- ==========================================================================
create table if not exists public.api_leads (
  id uuid primary key default gen_random_uuid(),
  company_name text not null,
  contact_name text not null,
  email text not null,
  expected_volume text, -- вільний текст: "до 1000 запитів/день", "інтеграція в наш продукт" тощо
  comment text,
  status text not null default 'new', -- new | contacted | issued_key | declined
  created_at timestamptz not null default now()
);

create index if not exists api_leads_status_idx on public.api_leads (status);

alter table public.api_leads enable row level security;

create policy "Service role can manage api_leads"
  on public.api_leads for all
  to service_role
  using (true)
  with check (true);

NOTIFY pgrst, 'reload schema';
