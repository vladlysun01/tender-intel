-- ==========================================================================
-- Окремий, вужчий за загальний get_db_size_info() бюджет місця конкретно
-- для фічі Prozorro.Продажі — за проханням користувача: спершу крутити
-- крон "для тестів" з жорстким стелею ~100 МБ (або менше), а не одразу
-- на весь вільний простір бази (загальний ліміт 500 МБ / мінімум 20%
-- вільного лишається окремою, ширшою перевіркою в sync-prozorro.ts і
-- далі діє незалежно).
-- ==========================================================================
create or replace function get_sale_storage_info()
returns table (total_bytes bigint, total_pretty text)
language sql security definer as $$
  select
    coalesce(sum(pg_total_relation_size(relid)), 0) as total_bytes,
    pg_size_pretty(coalesce(sum(pg_total_relation_size(relid)), 0)) as total_pretty
  from pg_catalog.pg_statio_user_tables
  where relname in ('sale_lots', 'sale_lot_bids', 'sale_lot_subscriptions', 'sale_lot_alert_log')
$$;
