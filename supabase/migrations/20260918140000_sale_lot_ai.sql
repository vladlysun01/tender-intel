-- ==========================================================================
-- AI-чат і кеш тексту документів для лотів Prozorro.Продажі — той самий
-- патерн, що tender_document_text_cache/tender_chat_messages.
-- ==========================================================================
create table if not exists public.sale_lot_document_text_cache (
  lot_id text primary key references public.sale_lots(id) on delete cascade,
  combined_text text not null,
  documents_extracted int not null default 0,
  extracted_at timestamptz not null default now()
);
alter table public.sale_lot_document_text_cache enable row level security;
-- Без жодної policy — закрито для anon/authenticated, лише service role.

create table if not exists public.sale_lot_chat_messages (
  id uuid primary key default gen_random_uuid(),
  lot_id text references public.sale_lots(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz not null default now()
);
create index if not exists idx_sale_lot_chat_lot on public.sale_lot_chat_messages (lot_id, created_at);

alter table public.sale_lot_chat_messages enable row level security;
create policy "public read sale lot chat" on public.sale_lot_chat_messages for select using (true);
grant select on public.sale_lot_chat_messages to anon, authenticated;

NOTIFY pgrst, 'reload schema';
