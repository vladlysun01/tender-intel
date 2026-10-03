-- ==========================================================================
-- ROADMAP-21/22 (2026-10-03) — скарги на АМКУ й договори, з аналізу
-- конкурента E-Tender. Схема підтверджена ЖИВИМ запитом до публічного
-- Prozorro API (не здогадка) — curl на реальні тендери з complaints/
-- contracts, 2026-10-03.
--
-- complaints — три можливі джерела в сирому тендері Prozorro: tender.complaints[],
-- tender.awards[].complaints[], tender.cancellations[].complaints[] — звідси
-- колонка source. author.identifier.id — ЄДРПОУ скаржника, напряму дає
-- атрибуцію компанії без додаткового джойну.
--
-- contracts — company_id резолвиться НЕ з самого контракту (поле suppliers
-- там часто порожнє для простих процедур типу priceQuotation), а через
-- awardID → tender.awards[].suppliers — робиться в коді синку
-- (scripts/sync-prozorro.ts), не в SQL.
--
-- raw jsonb на обох таблицях — схема Prozorro багатша за підтверджені поля
-- нижче (objections/remedies для скарг, milestones для договорів тощо) —
-- safety net, щоб не втрачати дані, які поки не виводимо в UI.
-- ==========================================================================

create table if not exists complaints (
  id text primary key, -- Prozorro complaint id
  tender_id text not null references tenders(id) on delete cascade,
  source text not null, -- 'tender' | 'award' | 'cancellation'
  complaint_number text, -- complaintID, людський номер (UA-2026-...-a.a1)
  status text,
  type text, -- 'complaint' | 'claim'
  company_id uuid references companies(id), -- резолвиться з author.identifier.id
  author_name text,
  title text,
  date_submitted timestamptz,
  date_updated timestamptz,
  raw jsonb,
  synced_at timestamptz not null default now()
);

create index if not exists idx_complaints_tender on complaints (tender_id);
create index if not exists idx_complaints_company on complaints (company_id);

create table if not exists contracts (
  id text primary key, -- Prozorro contract id
  tender_id text not null references tenders(id) on delete cascade,
  contract_number text, -- contractID
  status text, -- 'active' | 'cancelled' | 'terminated' тощо (реальні значення з Prozorro)
  award_id text,
  company_id uuid references companies(id), -- резолвиться через awardID → award.suppliers в коді синку
  amount numeric,
  currency text,
  title text,
  date_signed timestamptz,
  raw jsonb,
  synced_at timestamptz not null default now()
);

create index if not exists idx_contracts_tender on contracts (tender_id);
create index if not exists idx_contracts_company on contracts (company_id);

-- RLS без policy — лише service role (синк) пише, читання лише через RPC
-- нижче (SECURITY DEFINER), той самий підхід, що й tender_bids/companies
-- для публічних агрегатів.
alter table complaints enable row level security;
alter table contracts enable row level security;
revoke all on complaints from anon, authenticated;
revoke all on contracts from anon, authenticated;

-- Розширення get_company_dashboard_widgets (ROADMAP-19) двома новими
-- ключами — один round-trip для всієї сторінки досьє компанії, той самий
-- принцип, що й уже наявні 4 ключі.
--
-- SECURITY DEFINER + search_path=public — ОБОВ'ЯЗКОВО, інакше підзапити
-- до complaints/contracts (RLS без policy, revoke all from anon/authenticated)
-- валять ВЕСЬ виклик функції з "permission denied for table complaints"
-- під роллю anon/authenticated (invoker rights за замовчуванням). Знайдено
-- живим тестом 2026-10-03 — попередня версія цієї ж функції (ROADMAP-19,
-- лише buyers/regions/cpv/status) працювала й БЕЗ SECURITY DEFINER, бо
-- tenders/tender_bids/buyers мають прямий SELECT anon/authenticated —
-- різниця саме в нових захищених таблицях.
create or replace function get_company_dashboard_widgets(p_company_id uuid)
returns jsonb
language sql
security definer
set search_path = public
stable
as $$
  select jsonb_build_object(
    'buyers', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select b.name, b.region, count(*)::int as lot_count, coalesce(sum(t.estimated_value), 0) as budget
        from tender_bids tb
        join tenders t on t.id = tb.tender_id
        join buyers b on b.id = t.buyer_id
        where tb.company_id = p_company_id
        group by b.id, b.name, b.region
        order by budget desc nulls last
        limit 12
      ) x
    ),
    'regions', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select coalesce(b.region, 'Невідомо') as region, count(*)::int as lot_count, coalesce(sum(t.estimated_value), 0) as budget
        from tender_bids tb
        join tenders t on t.id = tb.tender_id
        join buyers b on b.id = t.buyer_id
        where tb.company_id = p_company_id
        group by 1
        order by budget desc nulls last
      ) x
    ),
    'cpv_breakdown', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select coalesce(t.category, 'Інше') as category, count(*)::int as lot_count, coalesce(sum(t.estimated_value), 0) as budget
        from tender_bids tb
        join tenders t on t.id = tb.tender_id
        where tb.company_id = p_company_id
        group by 1
        order by budget desc nulls last
      ) x
    ),
    'status_breakdown', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select
          case
            when tb.is_winner then 'Переможець'
            when t.status = 'cancelled' then 'Тендер скасовано'
            when t.status = 'unsuccessful' then 'Тендер неуспішний'
            when t.status = 'complete' then 'Переміг інший учасник'
            else 'Ще триває / на розгляді'
          end as status_label,
          count(*)::int as cnt
        from tender_bids tb
        join tenders t on t.id = tb.tender_id
        where tb.company_id = p_company_id
        group by 1
        order by cnt desc
      ) x
    ),
    'procedure_types', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select coalesce(t.procurement_method_type, 'Невідомо') as procedure_type, count(*)::int as lot_count, coalesce(sum(t.estimated_value), 0) as budget
        from tender_bids tb
        join tenders t on t.id = tb.tender_id
        where tb.company_id = p_company_id
        group by 1
        order by budget desc nulls last
      ) x
    ),
    'complaints', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select c.status, count(*)::int as cnt
        from complaints c
        where c.company_id = p_company_id
        group by 1
        order by cnt desc
      ) x
    ),
    'contracts', (
      select coalesce(jsonb_agg(x), '[]'::jsonb) from (
        select coalesce(co.status, 'Невідомо') as status, count(*)::int as cnt, coalesce(sum(co.amount), 0) as amount
        from contracts co
        where co.company_id = p_company_id
        group by 1
        order by cnt desc
      ) x
    )
  );
$$;

grant execute on function get_company_dashboard_widgets(uuid) to anon, authenticated;
