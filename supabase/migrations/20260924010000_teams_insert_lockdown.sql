-- Знайдено під час аудиту "перевір усі баги" (2026-09-24): фаза 3
-- додала перевірку тарифу перед створенням команди, але ЛИШЕ в
-- /api/team (Next.js route, service role). Сама RLS-політика "authenticated
-- can create team" (for insert with check (owner_id = auth.uid())) і
-- далі дозволяла БУДЬ-ЯКОМУ залогіненому користувачу вставити рядок у
-- teams напряму через supabase-js з консолі браузера — повністю
-- оминаючи перевірку Pro/Enterprise. team_invites і team_members уже
-- давно захищені так само (тільки service-role API, коментар у
-- 20260917040000_teams.sql) — teams була єдиним винятком.
revoke insert on public.teams from authenticated;

NOTIFY pgrst, 'reload schema';
