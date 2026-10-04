-- ==========================================================================
-- ROADMAP-25 (2026-10-04) — AI TenderCheck: структурований чекліст
-- документів із можливістю прикріпити файл до кожного пункту.
--
-- 1) checklist_items jsonb на tender_document_analysis — AI тепер поряд
--    із required_documents (текстовий підсумок, лишаємо для сумісності зі
--    старими 3 місцями рендеру) повертає ще й масив окремих пунктів.
-- 2) tender_checklist_progress — стан "зроблено" ПЕРСОНАЛЬНИЙ для кожного
--    користувача (не спільний на тендер, бо різні компанії готують різні
--    документи) + метадані прикріпленого файлу. Ключ (user_id, tender_id,
--    item_text) — текст пункту як ідентичність, не індекс масиву (індекс
--    "поїхав" би при повторному аналізі з force=true).
-- 3) Supabase Storage bucket "checklist-files" — приватний, доступ лише
--    власнику через перший сегмент шляху = user_id (стандартний патерн
--    Supabase Storage policies).
--
-- RLS: пам'ять [[tender-intel-rls-insert-bug]] — "FOR INSERT ... WITH
-- CHECK" в цьому Supabase-проєкті НЕ ПРАЦЮЄ надійно навіть з WITH CHECK
-- (true). Обов'язково "FOR ALL USING(...) WITH CHECK(...)", не окремі
-- policy на кожну команду.
-- ==========================================================================

alter table tender_document_analysis add column if not exists checklist_items jsonb;

create table if not exists tender_checklist_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tender_id text not null references tenders(id) on delete cascade,
  item_text text not null,
  done boolean not null default false,
  storage_path text,
  file_name text,
  updated_at timestamptz not null default now(),
  unique (user_id, tender_id, item_text)
);

create index if not exists idx_checklist_progress_user_tender on tender_checklist_progress (user_id, tender_id);

alter table tender_checklist_progress enable row level security;

create policy "own_checklist_progress" on tender_checklist_progress
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update, delete on tender_checklist_progress to authenticated;

-- Storage bucket — приватний (public=false), 20МБ ліміт, типові формати
-- тендерних документів (не виконувані файли).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'checklist-files',
  'checklist-files',
  false,
  20971520,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
)
on conflict (id) do nothing;

-- Перший сегмент шляху файлу = user_id — доступ лише власнику. Той самий
-- принцип FOR ALL (не окремі policy на select/insert/delete).
create policy "own_checklist_files" on storage.objects
  for all
  using (bucket_id = 'checklist-files' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'checklist-files' and (storage.foldername(name))[1] = auth.uid()::text);
