-- ==========================================================================
-- ROADMAP-01: Чат "Запитай AI про тендер" — вільний діалог по конкретній
-- закупівлі на основі тексту її документів.
--
-- tender_document_text_cache: той самий витягнутий текст документів, що
-- використовує /api/analyze-documents, але закешований окремо — щоб чат
-- НЕ перекачував і не перепарсював .docx/.pdf на кожне повідомлення.
-- Лише service role (немає жодної policy — RLS без policy = закрито для
-- anon/authenticated повністю).
-- ==========================================================================
create table tender_document_text_cache (
  tender_id text primary key references tenders(id) on delete cascade,
  combined_text text not null,
  documents_extracted int not null default 0,
  extracted_at timestamptz not null default now()
);
alter table tender_document_text_cache enable row level security;

-- ==========================================================================
-- Історія переписки по тендеру. Публічне читання (як tender_notes) — щоб
-- команда бачила спільну історію по тендеру; запис лише через
-- /api/tender-chat (service role), там же рахуємо денний ліміт повідомлень.
-- ==========================================================================
create table tender_chat_messages (
  id uuid primary key default gen_random_uuid(),
  tender_id text references tenders(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz not null default now()
);
create index idx_tender_chat_tender on tender_chat_messages (tender_id, created_at);

alter table tender_chat_messages enable row level security;
create policy "public read tender chat" on tender_chat_messages for select using (true);
grant select on tender_chat_messages to anon, authenticated;
