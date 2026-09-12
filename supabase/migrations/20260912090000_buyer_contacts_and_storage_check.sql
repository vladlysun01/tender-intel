-- ==========================================================================
-- Розширення даних про замовника (buyers) + легкі метадані по позиціях/
-- документах/питаннях тендеру + функція перевірки вільного місця на базі.
--
-- Контекст: узгоджено з користувачем 2026-09-12 — captur'имо contactPoint,
-- kind (buyer_type), повну адресу і questions (пункти 1,2,3,7 — "+").
-- tenderPeriod.startDate свідомо НЕ додаємо (пункт 6 — "-").
--
-- items (4) і documents (5) — ЛИШЕ легкі структуровані метадані (CPV/
-- кількість/одиниці виміру для items; url/title/тип для documents), БЕЗ
-- завантаження чи збереження вмісту файлів. Повний текст документів для
-- AI-аналізу й далі тягнеться НАЖИВО через lib/prozorro.ts + кешується
-- вибірково (лише для тендерів, які реально відкрив платний користувач)
-- у tender_document_text_cache — саме так і задумано в коментарі до
-- schema.sql, це НЕ те, що переповнило базу минулого разу (тоді зберігали
-- повний raw_data jsonb з усього тендеру для КОЖНОГО запису назавжди).
-- tender_items/tender_documents тут — на порядки легші (кілька коротких
-- text-полів на рядок, без бінарних даних).
-- ==========================================================================

alter table buyers
  add column if not exists street_address text,
  add column if not exists locality text,
  add column if not exists postal_code text;

-- ==========================================================================
-- Позиції закупівлі (items) — легкі структуровані дані, без документів.
-- delete+insert на кожен реprocessing тендеру (звичайна практика для
-- дочірніх записів списку в цьому скрипті), щоб не плодити дублі.
-- ==========================================================================
create table if not exists tender_items (
  id uuid primary key default gen_random_uuid(),
  tender_id text references tenders(id) on delete cascade,
  cpv_code text,
  description text,
  quantity numeric,
  unit text,
  delivery_date timestamptz,
  delivery_region text,
  created_at timestamptz not null default now()
);
create index if not exists idx_tender_items_tender on tender_items (tender_id);
create index if not exists idx_tender_items_cpv on tender_items (cpv_code);

-- ==========================================================================
-- Питання/відповіді по тендеру (questions) — часто містять контакт автора
-- питання (зазвичай учасник-постачальник, не замовник).
-- ==========================================================================
create table if not exists tender_questions (
  id uuid primary key default gen_random_uuid(),
  tender_id text references tenders(id) on delete cascade,
  author_name text,
  title text,
  description text,
  answer text,
  date_asked timestamptz,
  date_answered timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_tender_questions_tender on tender_questions (tender_id);

-- ==========================================================================
-- tender_documents вже існує в initial_schema.sql, але досі НІКОЛИ не
-- заповнювався скриптом синку (лише метадані документів — url/назва/тип/
-- дата, без вмісту файлу).
-- ==========================================================================

-- ==========================================================================
-- Перевірка вільного місця на базі перед/під час bulk backfill'у —
-- обов'язкова умова від користувача: завжди тримати 15-20% вільного
-- місця на Supabase, щоб не повторити минулу аварію (база "лягла", коли
-- скінчилось місце на free-тарифі).
--
-- Postgres сам не знає ліміт тарифного плану Supabase (це платформне
-- обмеження, не властивість бази) — тому ліміт передається скрипту
-- окремо (SUPABASE_STORAGE_LIMIT_MB, за замовчуванням 500 МБ — free tier).
-- Ця функція повертає лише реальний поточний розмір бази.
-- ==========================================================================
create or replace function get_db_size_info()
returns table (total_bytes bigint, total_pretty text)
language sql security definer as $$
  select pg_database_size(current_database()), pg_size_pretty(pg_database_size(current_database()))
$$;
