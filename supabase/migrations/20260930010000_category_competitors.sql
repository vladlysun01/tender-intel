-- ==========================================================================
-- "Хто зазвичай конкурує в цій категорії" v1 (2026-09-30, ROADMAP-18,
-- ідея №2 зі списку, схвалена користувачем: "давай тоді по порядку").
--
-- Первинна ідея (з попереднього обговорення) — "хто ще подавався САМЕ на
-- цей тендер" — на практиці для АКТИВНОГО (ще не завершеного) тендеру
-- склад учасників здебільшого прихований до етапу кваліфікації/аукціону
-- (щоб уникнути змови між учасниками) — таких даних просто нема поки
-- тендер відкритий, і будувати фічу саме на "цьому тендері" не вийде.
--
-- Реальна й уже наявна альтернатива (tender_bids уже синкається з
-- awards, без жодного нового API-виклику) — типові учасники САМЕ ЦІЄЇ
-- КАТЕГОРІЇ (t.category — той самий фільтр, що вже використовує
-- get_fit_score для competition_component): хто найчастіше бере участь
-- і як часто перемагає в тендерах такого типу загалом. Менш точно, ніж
-- "хто подався саме сюди", але доступно вже зараз і саме тоді, коли
-- рішення "чи братись" ще актуальне (до подачі заявки, не після).
-- ==========================================================================

create or replace function get_category_competitors(
  p_category text,
  p_exclude_company_id uuid default null,
  p_limit int default 6
)
returns table (
  company_id uuid,
  company_name text,
  total_bids bigint,
  total_wins bigint,
  win_rate numeric
)
language sql stable as $$
  with scoped as (
    select tb.company_id, tb.is_winner
    from tender_bids tb
    join tenders t on t.id = tb.tender_id
    where t.category = p_category
      and (p_exclude_company_id is null or tb.company_id <> p_exclude_company_id)
  ),
  agg as (
    select company_id, count(*) as total_bids, count(*) filter (where is_winner) as total_wins
    from scoped
    group by company_id
  )
  select a.company_id, c.name as company_name, a.total_bids, a.total_wins,
    round(100.0 * a.total_wins / a.total_bids, 1) as win_rate
  from agg a
  join companies c on c.id = a.company_id
  where a.total_bids >= 2
  order by a.total_bids desc
  limit p_limit
$$;

grant execute on function get_category_competitors(text, uuid, int) to anon, authenticated;
