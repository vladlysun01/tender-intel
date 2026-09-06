-- ==========================================================================
-- Агрегована статистика для адмінки (/admin, /api/admin/stats). SECURITY
-- DEFINER, щоб мати доступ до auth.users (системна схема, PostgREST не
-- пускає туди anon/authenticated напряму) — і свідомо БЕЗ grant для
-- anon/authenticated, викликається лише з service role через захищений
-- API-роут.
-- ==========================================================================
create or replace function get_admin_stats()
returns table (
  total_users bigint,
  total_companies bigint,
  total_tenders bigint,
  total_buyers bigint,
  total_plans bigint,
  saved_tenders_count bigint,
  ai_drafts_count bigint,
  chat_messages_count bigint,
  company_watches_count bigint,
  active_email_subscriptions bigint,
  outreach_total bigint,
  outreach_with_email bigint,
  outreach_replied bigint,
  emails_sent_total bigint
) language sql security definer as $$
  select
    (select count(*) from auth.users),
    (select count(*) from companies),
    (select count(*) from tenders),
    (select count(*) from buyers),
    (select count(*) from procurement_plans),
    (select count(*) from saved_tenders),
    (select count(*) from ai_bid_drafts),
    (select count(*) from tender_chat_messages),
    (select count(*) from company_watches),
    (select count(*) from email_subscriptions where is_active = true),
    (select count(*) from outreach_contacts),
    (select count(*) from outreach_contacts where email is not null),
    (select count(*) from outreach_contacts where response_status = 'replied'),
    (select count(*) from email_alert_log) + (select count(*) from company_watch_alert_log)
$$;

create or replace function get_recent_signups(p_limit int default 20)
returns table (email text, created_at timestamptz)
language sql security definer as $$
  select email, created_at from auth.users order by created_at desc limit p_limit
$$;
