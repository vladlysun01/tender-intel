revoke execute on function public.get_admin_stats() from PUBLIC, anon, authenticated;
grant execute on function public.get_admin_stats() to service_role;
alter function public.get_admin_stats() set search_path = pg_catalog, public;

revoke execute on function public.get_recent_signups(integer) from PUBLIC, anon, authenticated;
grant execute on function public.get_recent_signups(integer) to service_role;
alter function public.get_recent_signups(integer) set search_path = pg_catalog, public;

revoke execute on function public.get_ai_usage_stats() from PUBLIC, anon, authenticated;
grant execute on function public.get_ai_usage_stats() to service_role;
alter function public.get_ai_usage_stats() set search_path = pg_catalog, public;

revoke execute on function public.get_ai_usage_by_client(integer) from PUBLIC, anon, authenticated;
grant execute on function public.get_ai_usage_by_client(integer) to service_role;
alter function public.get_ai_usage_by_client(integer) set search_path = pg_catalog, public;
