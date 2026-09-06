-- TenderIntel — повна схема бази даних
-- Принцип: зберігаємо ТІЛЬКИ корпоративні/публічні дані. Жодних персональних
-- телефонів чи ПІБ конкретних фізосіб-контактів.
--
-- ВАЖЛИВО (ревізія від 2026-09-04): свідомо НЕ зберігаємо повний сирий
-- обʼєкт тендеру з Prozorro (раніше — колонка raw_data jsonb). Це і було
-- причиною переповнення бази: повний обʼєкт з документами/awards/questions
-- важить у рази більше за потрібні нам поля, і зберігався для КОЖНОГО
-- тендеру назавжди. Замість цього тримаємо в БД лише поля, потрібні для
-- пошуку/фільтрів/аналітики, а повний JSON (опис, позиції, документи)
-- тягнемо НАЖИВО з публічного Prozorro API за tenders.id саме в момент,
-- коли він реально потрібен — генерація AI-чернетки чи аналіз документів
-- (див. lib/prozorro.ts).


-- ==========================================================================
-- Компанії-учасники (тільки юридичні/публічні реєстраційні дані)
-- ==========================================================================
create table companies (
  id uuid primary key default gen_random_uuid(),
  edrpou text unique not null,
  name text not null,
  region text,
  address text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  total_bids int not null default 0,
  total_wins int not null default 0,
  created_at timestamptz not null default now()
);
create index idx_companies_edrpou on companies (edrpou);
create index idx_companies_region on companies (region);

-- ==========================================================================
-- Замовники (окремо від компаній-учасників — інша роль у процесі)
-- ==========================================================================
create table buyers (
  id uuid primary key default gen_random_uuid(),
  edrpou text unique not null,
  name text not null,
  region text,
  buyer_type text, -- 'держорган' | 'лікарня' | 'школа' | 'комунальне_підприємство' | інше
  contact_name text, -- посадова особа замовника (офіційно публікується Prozorro, не наш скрейпинг)
  contact_email text,
  contact_phone text,
  created_at timestamptz not null default now()
);
create index idx_buyers_region on buyers (region);

-- ==========================================================================
-- Тендери
-- ==========================================================================
create table tenders (
  id text primary key, -- прозорро tender id, беремо як є, не перегенеровуємо
  title text not null,
  cpv_code text,
  category text,
  buyer_id uuid references buyers(id),
  estimated_value numeric,
  currency text default 'UAH',
  status text, -- active/complete/cancelled/unsuccessful тощо, за Prozorro статусами
  procurement_method_type text, -- aboveThreshold / aboveThresholdEU / belowThreshold / reporting тощо
  deadline timestamptz, -- tenderPeriod.endDate — дедлайн подачі заявки
  date_published timestamptz,
  date_modified timestamptz,
  tender_number text, -- людський tenderID (напр. UA-2024-01-01-000123-a) — лінк на prozorro.gov.ua/tender/<tender_number>
  created_at timestamptz not null default now()
);
create index idx_tenders_deadline on tenders (deadline);
create index idx_tenders_cpv on tenders (cpv_code);
create index idx_tenders_category on tenders (category);
create index idx_tenders_buyer on tenders (buyer_id);
create index idx_tenders_date_modified on tenders (date_modified);
create index idx_tenders_status on tenders (status);

-- ==========================================================================
-- Документи тендеру (зокрема технічне завдання — критично для Фази 3,
-- AI-чернетки заявки читатимуть саме ці документи)
-- ==========================================================================
create table tender_documents (
  id uuid primary key default gen_random_uuid(),
  tender_id text references tenders(id) on delete cascade,
  document_type text, -- 'technicalSpecifications' | 'notice' | 'evaluationCriteria' тощо
  title text,
  url text,
  date_published timestamptz,
  created_at timestamptz not null default now()
);
create index idx_tender_documents_tender on tender_documents (tender_id);
create index idx_tender_documents_type on tender_documents (document_type);

-- ==========================================================================
-- Звʼязок тендер ↔ компанія-учасник (ставки/пропозиції)
-- ==========================================================================
create table tender_bids (
  id uuid primary key default gen_random_uuid(),
  tender_id text references tenders(id) on delete cascade,
  company_id uuid references companies(id) on delete cascade,
  bid_amount numeric,
  is_winner boolean not null default false,
  date_submitted timestamptz,
  created_at timestamptz not null default now(),
  unique (tender_id, company_id)
);
create index idx_bids_company on tender_bids (company_id);
create index idx_bids_tender on tender_bids (tender_id);
create index idx_bids_winner on tender_bids (is_winner);

-- ==========================================================================
-- Користувачі продукту (клієнти, що платять за підписку) — авторизація
-- через Supabase Auth, тут лише профіль
-- ==========================================================================
create table user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  company_name text,
  created_at timestamptz not null default now()
);

-- ==========================================================================
-- Підписки / білінг (патерн ідентичний TeacherPlan + WayForPay)
-- ==========================================================================
create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  plan text not null default 'basic', -- basic | pro | enterprise
  status text not null default 'inactive', -- active | inactive | cancelled | past_due
  wayforpay_order_ref text,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index idx_subscriptions_user on subscriptions (user_id);

-- ==========================================================================
-- Прості email-підписки БЕЗ авторизації — тимчасове рішення, щоб
-- перевірити роботу сповіщень вже зараз, до повноцінної реєстрації.
-- Пізніше можна буде мігрувати ці записи під user_id, коли зробимо логін.
-- ==========================================================================
create table email_subscriptions (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  cpv_prefix text, -- перші цифри CPV-коду для грубого фільтра категорії
  category text,
  region text,
  min_value numeric,
  is_active boolean not null default true,
  frequency text not null default 'instant', -- 'instant' | 'weekly'
  last_digest_sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index idx_email_subscriptions_active on email_subscriptions (is_active);

-- Лог відправлених листів по підписці — щоб не дублювати сповіщення
create table email_alert_log (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid references email_subscriptions(id) on delete cascade,
  tender_id text references tenders(id) on delete cascade,
  sent_at timestamptz not null default now(),
  unique (subscription_id, tender_id)
);

create table alert_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  cpv_codes text[] default '{}',
  regions text[] default '{}',
  min_value numeric,
  max_value numeric,
  keywords text[] default '{}',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create index idx_alert_rules_user on alert_rules (user_id);

-- Лог відправлених сповіщень, щоб не дублювати
create table alert_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  tender_id text references tenders(id) on delete cascade,
  sent_at timestamptz not null default now(),
  unique (user_id, tender_id)
);

-- ==========================================================================
-- Службова таблиця курсору синхронізації (offset для пагінації Prozorro API)
-- ==========================================================================
create table sync_state (
  key text primary key,
  value text,
  updated_at timestamptz not null default now()
);

-- ==========================================================================
-- Контакти для холодного аутріч (ФАЗА 0, окремо від основного продукту)
-- ЛИШЕ корпоративні email (info@, sales@ тощо), НІКОЛИ персональні номери
-- телефонів чи дані конкретної фізособи
-- ==========================================================================
create table outreach_contacts (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies(id) on delete cascade,
  email text,
  phone text, -- ЛИШЕ загальний корпоративний номер (приймальня/відділ продажів із сайту компанії)
  source text, -- 'company_website' | 'edr_registry' тощо
  collected_at timestamptz not null default now(),
  contacted_at timestamptz,
  response_status text default 'not_contacted' -- not_contacted | replied | converted | unsubscribed
);
create index idx_outreach_company on outreach_contacts (company_id);

-- ==========================================================================
-- ФАЗА 3: AI-чернетки тендерних заявок (диференціатор)
-- ==========================================================================
create table ai_bid_drafts (
  id uuid primary key default gen_random_uuid(),
  tender_id text references tenders(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  draft_content text,
  generated_at timestamptz not null default now()
);
create index idx_ai_drafts_user on ai_bid_drafts (user_id);

-- ==========================================================================
-- RLS: користувачі бачать тільки свої alert_rules/subscriptions/ai_bid_drafts.
-- Дані tenders/companies/buyers/tender_bids публічні для будь-якого
-- автентифікованого користувача продукту (це і є сам продукт)
-- ==========================================================================
alter table alert_rules enable row level security;
alter table subscriptions enable row level security;
alter table ai_bid_drafts enable row level security;
alter table user_profiles enable row level security;
alter table alert_log enable row level security;

create policy "users manage own alert_rules" on alert_rules
  for all using (auth.uid() = user_id);

create policy "users view own subscriptions" on subscriptions
  for select using (auth.uid() = user_id);

create policy "users manage own ai_bid_drafts" on ai_bid_drafts
  for all using (auth.uid() = user_id);

create policy "users manage own profile" on user_profiles
  for all using (auth.uid() = id);

create policy "users view own alert_log" on alert_log
  for select using (auth.uid() = user_id);

-- ==========================================================================
-- ФАЗА 2: Аналітика замовника (основа Win Probability)
-- Рахує на реальній історії тендерів конкретного замовника:
-- скільки в нього тендерів, скільки РІЗНИХ компаній перемагали
-- (мало = "закритий" замовник, є ознаки інкумбента), середню кількість
-- учасників на тендер, і середню знижку переможця від очікуваної вартості.
-- ==========================================================================
create or replace function get_buyer_analytics(p_buyer_id uuid)
returns table (
  total_tenders bigint,
  unique_winners bigint,
  avg_bidders numeric,
  avg_discount_pct numeric,
  win_score int
) language sql stable as $$
  with tender_stats as (
    select t.id, count(tb.id) as bidder_count
    from tenders t
    left join tender_bids tb on tb.tender_id = t.id
    where t.buyer_id = p_buyer_id
    group by t.id
  ),
  winner_stats as (
    select tb.company_id, t.estimated_value, tb.bid_amount
    from tender_bids tb
    join tenders t on t.id = tb.tender_id
    where t.buyer_id = p_buyer_id and tb.is_winner = true
  ),
  base as (
    select
      (select count(*) from tenders where buyer_id = p_buyer_id)::bigint as total_tenders,
      (select count(distinct company_id) from winner_stats)::bigint as unique_winners,
      (select round(avg(bidder_count), 1) from tender_stats) as avg_bidders,
      (select round(avg(case when estimated_value > 0 and bid_amount is not null
          then (1 - bid_amount::numeric / estimated_value) * 100 end), 1)
       from winner_stats) as avg_discount_pct
  )
  select
    total_tenders, unique_winners, avg_bidders, avg_discount_pct,
    -- Win Score: відкритість замовника (0-40) + мала конкуренція (0-30) + мʼяка ціна (0-30)
    greatest(0, least(100, round(
      coalesce(least(40, (unique_winners::numeric / greatest(total_tenders, 1)) * 40), 20)
      + coalesce(greatest(0, 30 - avg_bidders * 3), 15)
      + coalesce(greatest(0, 30 - avg_discount_pct), 15)
    )))::int as win_score
  from base
$$;

grant execute on function get_buyer_analytics(uuid) to anon, authenticated;

-- ==========================================================================
-- ФАЗА 2: Досьє компанії — профіль переможця (дзеркальна фіча до
-- аналітики замовника): топ-категорії, топ-замовники, середня знижка
-- ==========================================================================
create or replace function get_company_analytics(p_company_id uuid)
returns table (
  total_bids bigint,
  total_wins bigint,
  avg_discount_pct numeric,
  top_category text,
  top_category_wins bigint,
  top_buyer text,
  top_buyer_wins bigint
) language sql stable as $$
  with wins as (
    select tb.tender_id, tb.bid_amount, t.category, t.estimated_value, t.buyer_id, b.name as buyer_name
    from tender_bids tb
    join tenders t on t.id = tb.tender_id
    join buyers b on b.id = t.buyer_id
    where tb.company_id = p_company_id and tb.is_winner = true
  ),
  by_category as (
    select category, count(*) as wins from wins where category is not null
    group by category order by wins desc limit 1
  ),
  by_buyer as (
    select buyer_name, count(*) as wins from wins where buyer_name is not null
    group by buyer_name order by wins desc limit 1
  )
  select
    (select total_bids from companies where id = p_company_id)::bigint,
    (select total_wins from companies where id = p_company_id)::bigint,
    (select round(avg(case when estimated_value > 0 and bid_amount is not null
        then (1 - bid_amount::numeric / estimated_value) * 100 end), 1) from wins),
    (select category from by_category),
    (select wins from by_category)::bigint,
    (select buyer_name from by_buyer),
    (select wins from by_buyer)::bigint
$$;

grant execute on function get_company_analytics(uuid) to anon, authenticated;

-- ==========================================================================
-- ФАЗА 2: Радар "тендер на переторги" — знаходить пари замовник+категорія,
-- де тендери публікуються регулярно (2+ рази), і показує, наскільки
-- "прострочений" наступний тендер відносно типового інтервалу.
-- ==========================================================================
create or replace function get_recompete_radar(p_limit int default 20)
returns table (
  buyer_id uuid,
  buyer_name text,
  category text,
  region text,
  tender_count bigint,
  avg_interval_days numeric,
  days_since_last numeric,
  overdue_ratio numeric
) language sql stable as $$
  with pairs as (
    select
      t.buyer_id,
      b.name as buyer_name,
      b.region,
      t.category,
      count(*) as tender_count,
      array_agg(t.date_published order by t.date_published) as dates
    from tenders t
    join buyers b on b.id = t.buyer_id
    where t.category is not null and t.date_published is not null
    group by t.buyer_id, b.name, b.region, t.category
    having count(*) >= 2
  ),
  intervals as (
    select
      buyer_id, buyer_name, region, category, tender_count,
      dates[array_length(dates, 1)] as last_date,
      (extract(epoch from (dates[array_length(dates,1)] - dates[1])) / 86400.0)
        / greatest(array_length(dates,1) - 1, 1) as avg_interval_days
    from pairs
  )
  select
    buyer_id, buyer_name, category, region, tender_count,
    round(avg_interval_days, 0) as avg_interval_days,
    round(extract(epoch from (now() - last_date)) / 86400.0, 0) as days_since_last,
    round(
      (extract(epoch from (now() - last_date)) / 86400.0) / greatest(avg_interval_days, 1),
      2
    ) as overdue_ratio
  from intervals
  where avg_interval_days > 0
  order by overdue_ratio desc
  limit p_limit
$$;

grant execute on function get_recompete_radar(int) to anon, authenticated;

-- ==========================================================================
-- Динаміка середньої ціни тендерів по категорії, по місяцях —
-- для графіка на окремій сторінці
-- ==========================================================================
create or replace function get_category_price_trend(p_category text)
returns table (
  month date,
  avg_value numeric,
  tender_count bigint
) language sql stable as $$
  select
    date_trunc('month', date_published)::date as month,
    round(avg(estimated_value), 0) as avg_value,
    count(*) as tender_count
  from tenders
  where category = p_category
    and date_published is not null
    and estimated_value is not null
    and estimated_value > 0
  group by date_trunc('month', date_published)
  order by month
$$;

grant execute on function get_category_price_trend(text) to anon, authenticated;

-- ==========================================================================
-- API-ключі для преміум-клієнтів, які тягнуть дані у власні системи.
-- Без публічного self-service поки що — ключі видаються вручну через
-- SQL Editor, доки не буде повноцінного білінгу.
-- ==========================================================================
create table api_keys (
  id uuid primary key default gen_random_uuid(),
  key text unique not null,
  client_name text not null,
  tier text not null default 'basic', -- basic | pro | enterprise — на майбутнє для лімітів
  is_active boolean not null default true,
  requests_count int not null default 0,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index idx_api_keys_key on api_keys (key);

-- Приклад видачі ключа клієнту (виконати вручну, підставивши назву):
-- insert into api_keys (key, client_name) values (encode(gen_random_bytes(24), 'hex'), 'Назва Клієнта');

-- ==========================================================================
-- "Як переміг переможець" — інформація про переможця конкретного тендеру
-- разом з його загальним досьє
-- ==========================================================================
create or replace function get_tender_winner(p_tender_id text)
returns table (
  company_id uuid,
  company_name text,
  bid_amount numeric,
  estimated_value numeric,
  discount_pct numeric,
  total_wins int,
  avg_discount_pct numeric,
  top_category text
) language sql stable as $$
  select
    c.id as company_id,
    c.name as company_name,
    tb.bid_amount,
    t.estimated_value,
    round(case when t.estimated_value > 0 and tb.bid_amount is not null
      then (1 - tb.bid_amount::numeric / t.estimated_value) * 100 end, 1) as discount_pct,
    c.total_wins,
    (select ga.avg_discount_pct from get_company_analytics(c.id) ga) as avg_discount_pct,
    (select ga.top_category from get_company_analytics(c.id) ga) as top_category
  from tender_bids tb
  join tenders t on t.id = tb.tender_id
  join companies c on c.id = tb.company_id
  where tb.tender_id = p_tender_id and tb.is_winner = true
  limit 1
$$;

grant execute on function get_tender_winner(text) to anon, authenticated;

-- ==========================================================================
-- Плани закупівель — наміри замовників ще ДО офіційного тендеру
-- (окремий Prozorro endpoint /plans, синхронізується окремим скриптом)
-- ==========================================================================
create table procurement_plans (
  id text primary key,
  title text not null,
  cpv_code text,
  category text,
  buyer_id uuid references buyers(id),
  budget numeric,
  currency text default 'UAH',
  planned_date timestamptz, -- орієнтовний період проведення тендеру
  date_published timestamptz,
  created_at timestamptz not null default now()
);
create index idx_plans_buyer on procurement_plans (buyer_id);
create index idx_plans_category on procurement_plans (category);

alter table procurement_plans enable row level security;
create policy "public read plans" on procurement_plans for select using (true);
grant select on procurement_plans to anon, authenticated;

-- ==========================================================================
-- Командна співпраця — нотатки до тендерів. Поки без повної авторизації
-- (як і email_subscriptions) — публічні нотатки з іменем автора, а не
-- приватні per-команда. Коли зʼявиться логін — перенесемо під user_id/team_id.
-- ==========================================================================
create table tender_notes (
  id uuid primary key default gen_random_uuid(),
  tender_id text references tenders(id) on delete cascade,
  author_name text not null,
  note_text text not null,
  created_at timestamptz not null default now()
);
create index idx_tender_notes_tender on tender_notes (tender_id);

alter table tender_notes enable row level security;
create policy "public read notes" on tender_notes for select using (true);
create policy "public insert notes" on tender_notes for insert with check (true);
grant select, insert on tender_notes to anon, authenticated;

-- ==========================================================================
-- ФАЗА: AI-аналіз документів тендеру (кваліфікаційні вимоги, перелік
-- потрібних документів, ключові дедлайни, ризики) — читаємо не тільки
-- метадані, а сам текст документації.
-- ==========================================================================
create table tender_document_analysis (
  id uuid primary key default gen_random_uuid(),
  tender_id text references tenders(id) on delete cascade,
  qualification_requirements text,
  required_documents text,
  key_deadlines text,
  risks_notes text,
  documents_analyzed int not null default 0,
  raw_analysis jsonb, -- структурована відповідь AI по ЦЬОМУ тендеру (не сирий Prozorro-обʼєкт) — маленька, по одній на тендер, не проблема для розміру бази
  analyzed_at timestamptz not null default now(),
  unique (tender_id)
);
create index idx_doc_analysis_tender on tender_document_analysis (tender_id);

alter table tender_document_analysis enable row level security;
create policy "public read doc analysis" on tender_document_analysis for select using (true);
grant select on tender_document_analysis to anon, authenticated;
-- insert/update робить тільки API-роут через service role, публічного
-- insert-доступу немає

-- ==========================================================================
-- ФАЗА: Стеження за компанією-конкурентом — сповіщення, коли обрана
-- компанія зʼявляється учасником/переможцем у щойно синхронізованому
-- тендері. Публічно, без авторизації (як email_subscriptions), email
-- НЕ читається анонімним ключем — тільки insert, читає лише service role
-- у скрипті розсилки.
-- ==========================================================================
create table company_watches (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references companies(id) on delete cascade,
  email text not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (company_id, email)
);
create index idx_company_watches_company on company_watches (company_id);
create index idx_company_watches_active on company_watches (is_active);

alter table company_watches enable row level security;
create policy "public insert watch" on company_watches for insert with check (true);
grant insert on company_watches to anon, authenticated;
-- Свідомо БЕЗ select-політики для anon — ніхто, крім service role
-- (наш скрипт розсилки), не може прочитати чужі email/список стеження.

-- Лог відправлених сповіщень про конкурентів — щоб не дублювати
create table company_watch_alert_log (
  id uuid primary key default gen_random_uuid(),
  watch_id uuid references company_watches(id) on delete cascade,
  tender_id text references tenders(id) on delete cascade,
  sent_at timestamptz not null default now(),
  unique (watch_id, tender_id)
);

-- ==========================================================================
-- get_tender_bids_full — використовується сторінкою картки тендеру
-- (app/(app)/tenders/[id]/page.tsx) для показу списку учасників разом
-- з даними компанії одним запитом
-- ==========================================================================
create or replace function get_tender_bids_full(p_tender_id text)
returns table (
  company_id uuid,
  company_name text,
  edrpou text,
  region text,
  total_wins int,
  bid_amount numeric,
  is_winner boolean
) language sql stable as $$
  select
    c.id as company_id,
    c.name as company_name,
    c.edrpou,
    c.region,
    c.total_wins,
    tb.bid_amount,
    tb.is_winner
  from tender_bids tb
  join companies c on c.id = tb.company_id
  where tb.tender_id = p_tender_id
  order by tb.is_winner desc, tb.bid_amount asc nulls last
$$;

grant execute on function get_tender_bids_full(text) to anon, authenticated;
