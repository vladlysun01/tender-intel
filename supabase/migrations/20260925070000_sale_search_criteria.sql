-- "Критерії пошуку" для Продажів (2026-09-25, запит користувача:
-- "добав блок критерії пошуку... для вкладки продажі") — той самий
-- принцип, що вже є для тендерів (search_criteria, 2026-09-24), тут
-- selling_method замість category/cpv_prefix/buyer_type (категорії
-- Prozorro.Продажі — SALE_CATEGORIES, той самий довідник, що на
-- /sales-category), без deadline_days/keywords (для лотів не так
-- природно застосовні, як для тендерів).
create table if not exists sale_search_criteria (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  team_id uuid references teams(id) on delete cascade,
  label text not null,
  selling_method text, -- код категорії з lib/saleCategories.ts, null = усі категорії
  region text,
  min_value numeric,
  max_value numeric,
  created_at timestamptz not null default now()
);

create index if not exists sale_search_criteria_user_idx on sale_search_criteria (user_id);
create index if not exists sale_search_criteria_team_idx on sale_search_criteria (team_id) where team_id is not null;

alter table sale_search_criteria enable row level security;

-- FOR ALL (не окремо FOR INSERT) — за пам'яткою проєкту: голі
-- "FOR INSERT ... WITH CHECK" ненадійно провалюються в цьому проєкті.
create policy "sale_search_criteria_owner_or_team" on sale_search_criteria
  for all
  using (
    user_id = auth.uid()
    or (team_id is not null and team_id in (select team_id from team_members where user_id = auth.uid()))
  )
  with check (
    user_id = auth.uid()
    or (team_id is not null and team_id in (select team_id from team_members where user_id = auth.uid()))
  );

grant select, insert, update, delete on sale_search_criteria to authenticated;

NOTIFY pgrst, 'reload schema';
