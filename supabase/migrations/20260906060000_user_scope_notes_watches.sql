-- ==========================================================================
-- Прив'язка нотаток і стеження за компаніями до акаунту (тепер, коли є
-- логін). Раніше tender_notes/company_watches були публічні без
-- авторизації — свідомо, бо логіну не існувало. Тепер УСІ сторінки
-- застосунку за замком (app)/layout.tsx, тож "публічні нотатки" насправді
-- означали б, що нотатки ОДНОГО платного клієнта видно ІНШОМУ — витік
-- конкурентної стратегії між непов'язаними клієнтами. Виправляємо:
-- нотатки і стеження стають приватними per-акаунт (в майбутньому — per-team,
-- коли з'явиться командний тариф).
-- ==========================================================================

alter table tender_notes add column user_id uuid references auth.users(id) on delete cascade default auth.uid();
alter table company_watches add column user_id uuid references auth.users(id) on delete cascade default auth.uid();

drop policy if exists "public read notes" on tender_notes;
drop policy if exists "public insert notes" on tender_notes;
create policy "users manage own notes" on tender_notes
  for all using (auth.uid() = user_id);

-- company_watches і раніше НЕ мала select-policy для anon (свідомо — щоб
-- ніхто не бачив чужий email/список стеження). Тепер власник нарешті може
-- побачити СВОЇ Ж записи.
create policy "users view own watches" on company_watches
  for select using (auth.uid() = user_id);

-- Стара insert-policy "public insert watch" мала with check (true) — це
-- дозволяло вставити рядок з ЧУЖИМ user_id (default спрацьовує лише коли
-- клієнт not передає user_id явно, а перевірки на збіг не було). Замінюємо
-- на перевірку, що user_id — це саме той, хто робить запит.
drop policy if exists "public insert watch" on company_watches;
create policy "users insert own watches" on company_watches
  for insert with check (auth.uid() = user_id);
