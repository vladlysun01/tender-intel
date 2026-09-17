-- ==========================================================================
-- ФІКС: "infinite recursion detected in policy for relation team_members".
-- Знайдено автономним аудитом безпеки 2026-09-18 (реальним запитом
-- anon-ключем до team_invites — не витік даних, RLS і так блокував
-- усе за замовчуванням, але сам запит падав з помилкою 42P17 замість
-- порожнього результату).
--
-- Причина: "team members can view team roster" на team_members мала
-- підзапит ДО ТІЄЇ Ж team_members у власній USING-умові — Postgres
-- заново застосовує RLS-політику таблиці всередині її ж підзапиту,
-- і так до нескінченності.
--
-- Фікс — стандартний патерн для self-referential RLS: SECURITY DEFINER
-- функція, яка читає team_members БЕЗ застосування RLS (виконується від
-- імені власника функції), розриваючи рекурсію.
-- ==========================================================================
create or replace function public.is_team_member(check_team_id uuid)
returns boolean
language sql security definer stable as $$
  select exists (
    select 1 from public.team_members
    where team_id = check_team_id and user_id = auth.uid()
  );
$$;

drop policy if exists "team members can view team roster" on public.team_members;
create policy "team members can view team roster" on public.team_members
  for select using (public.is_team_member(team_id));

NOTIFY pgrst, 'reload schema';
