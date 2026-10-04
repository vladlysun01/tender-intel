-- ==========================================================================
-- ROADMAP-23 (2026-10-04) — AI TenderAdvisor: персоналізовані рекомендації
-- тендерів. Запит користувача: "роботи буде багато... продовжуй".
--
-- ПЕРЕДУМОВА, знайдена під час роботи: user_profiles не мав ЖОДНОГО
-- зв'язку між акаунтом користувача і конкретним рядком companies (лише
-- вільний текст company_name, не ЄДРПОУ) — без цього персоналізація
-- неможлива взагалі, хоч би який гарний був алгоритм скорингу. Додано
-- company_edrpou — користувач сам вводить свій ЄДРПОУ в /account
-- (app/(app)/account/page.tsx), той самий принцип, що й уже наявний
-- company_name.
--
-- Скоринг переВИКОРИСТОВУЄ формулу get_fit_score (buyer 60% / конкуренція
-- 40%, ROADMAP-23 примітка про "суміжні RPC" в ROADMAP.md), додаючи зверху
-- персоналізацію: бонус за категорію, де компанія вже перемагала, і бонус
-- за замовника, з яким вже була справа. Ваги перебалансовано (50%/30%/
-- 12%/8%), щоб сума залишалась у межах 0-100.
-- ==========================================================================

alter table user_profiles add column if not exists company_edrpou text;

create or replace function get_recommended_tenders(p_edrpou text, p_limit int default 8)
returns table (
  tender_id text,
  title text,
  estimated_value numeric,
  currency text,
  deadline timestamptz,
  buyer_name text,
  category text,
  fit_score int,
  reason text
)
language sql
stable
as $$
  with my_company as (
    select id from companies where edrpou = p_edrpou
  ),
  my_categories as (
    select distinct t.category
    from tender_bids tb
    join tenders t on t.id = tb.tender_id
    where tb.company_id = (select id from my_company) and tb.is_winner = true
  ),
  my_buyers as (
    select distinct t.buyer_id
    from tender_bids tb
    join tenders t on t.id = tb.tender_id
    where tb.company_id = (select id from my_company)
  ),
  already_bid as (
    select tender_id from tender_bids where company_id = (select id from my_company)
  ),
  -- Лише те, на що РЕАЛЬНО можна подати заявку просто зараз (deadline —
  -- це tenderPeriod.endDate з Prozorro, саме строк подачі, не виконання).
  candidates as (
    select t.id, t.title, t.estimated_value, t.currency, t.deadline, t.category, t.buyer_id, b.name as buyer_name
    from tenders t
    join buyers b on b.id = t.buyer_id
    where t.status = 'active.tendering'
      and t.deadline > now()
      and (select id from my_company) is not null
      and t.id not in (select tender_id from already_bid)
  ),
  bidder_counts as (
    select c.id as tender_id, count(tb.id) as bidder_count
    from candidates c
    left join tender_bids tb on tb.tender_id = c.id
    group by c.id
  ),
  scored as (
    select
      c.*,
      coalesce(ba.win_score, 50) as buyer_component,
      case
        when coalesce(bc.bidder_count, 0) = 0 then 70
        when bc.bidder_count <= 1 then 90
        when bc.bidder_count <= 2 then 75
        when bc.bidder_count <= 4 then 55
        else 35
      end as competition_component,
      (c.category in (select category from my_categories)) as category_match,
      (c.buyer_id in (select buyer_id from my_buyers)) as buyer_match
    from candidates c
    left join lateral get_buyer_analytics(c.buyer_id, c.category) ba on true
    left join bidder_counts bc on bc.tender_id = c.id
  )
  select
    s.id as tender_id,
    s.title,
    s.estimated_value,
    s.currency,
    s.deadline,
    s.buyer_name,
    s.category,
    least(99, round(
      0.5 * s.buyer_component +
      0.3 * s.competition_component +
      (case when s.category_match then 12 else 0 end) +
      (case when s.buyer_match then 8 else 0 end)
    )::int) as fit_score,
    case
      when s.category_match and s.buyer_match then 'Ваша категорія · вже працювали з цим замовником'
      when s.category_match then 'Ваша категорія — ви вже перемагали тут раніше'
      when s.buyer_match then 'Ви вже працювали з цим замовником'
      else 'Надійний замовник, помірна конкуренція'
    end as reason
  from scored s
  order by fit_score desc, s.deadline asc
  limit p_limit;
$$;

grant execute on function get_recommended_tenders(text, int) to anon, authenticated;
