-- ==========================================================================
-- Запит користувача 2026-10-02: скрінів BI-дашбордів E-Tender (аналог
-- конкурента) з переліком віджетів "аналітика участі постачальника" —
-- "про аналізуй шо в нас нема шо в них є".
--
-- З 8 віджетів E-Tender РЕАЛЬНО будуємо зараз лише ті 4, під які вже є
-- дані в нашій базі (companies/tenders/tender_bids/buyers):
--   - Замовники (бюджет/кількість лотів по замовниках)
--   - Регіони (бюджет/кількість по регіонах замовників)
--   - CPV/категорії за БЮДЖЕТОМ (на відміну від уже наявного
--     "Перемоги по категоріях" — те лише кількість перемог)
--   - Статуси пропозицій — АПРОКСИМАЦІЯ зі status тендеру + is_winner,
--     чесно позначена як наближена: Prozorro-подібний повний життєвий
--     цикл заявки (кваліфікація/дискваліфікація/в черзі) ми не зберігаємо
--     окремим полем — лише фінальний is_winner.
--
-- НЕ будуємо (задокументовано для користувача окремо, не тут):
--   - "Типи процедур" — procurement_method_type в tenders є в схемі, але
--     100% NULL по всіх 141К рядків (sync ніколи його не заповнював) —
--     без повторного запуску sync (навмисно вимкнений) немає звідки
--     взяти дані, бекфілити нема з чого (сирий payload Prozorro ніде
--     не зберігається).
--   - "Статуси скарг на АМКУ" і "Договори" — зовсім нових таблиць даних
--     немає взагалі, Prozorro API це окремі ендпоінти (complaints,
--     contracts), які sync ніколи не викликав.
-- ==========================================================================

create or replace function get_company_dashboard_widgets(p_company_id uuid)
returns jsonb
language sql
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
    )
  );
$$;

grant execute on function get_company_dashboard_widgets(uuid) to anon, authenticated;
