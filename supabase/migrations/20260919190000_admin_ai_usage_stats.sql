-- Адмінка не мала жодної видимості в реальні витрати на Anthropic —
-- ai_feature_usage вже логує кожну дію, але тільки для rate-limit, ніхто
-- не дивився в суму. Запит користувача 2026-09-19: бачити скільки
-- токенів згорає й скільки запитів було по кожному клієнту.
-- Та сама конвенція, що get_admin_stats/get_recent_signups: SECURITY
-- DEFINER (для join з auth.users), без grant для anon/authenticated —
-- лише через service role з захищеного /api/admin/* роуту.
create or replace function get_ai_usage_stats()
returns table (
  actions_today bigint,
  actions_total bigint,
  input_tokens_today bigint,
  output_tokens_today bigint,
  input_tokens_total bigint,
  output_tokens_total bigint
) language sql security definer as $$
  select
    (select count(*) from ai_feature_usage where used_at > now() - interval '1 day'),
    (select count(*) from ai_feature_usage),
    (select coalesce(sum(input_tokens), 0) from ai_feature_usage where used_at > now() - interval '1 day'),
    (select coalesce(sum(output_tokens), 0) from ai_feature_usage where used_at > now() - interval '1 day'),
    (select coalesce(sum(input_tokens), 0) from ai_feature_usage),
    (select coalesce(sum(output_tokens), 0) from ai_feature_usage)
$$;

-- identifier — user_id (uuid, залогінені) або "ip:x.x.x.x" (анонімні,
-- free-тариф без акаунту) — регексом відсікаємо валідні UUID перед join,
-- бо ::uuid на "ip:..." впав би помилкою для всього запиту.
create or replace function get_ai_usage_by_client(p_limit int default 50)
returns table (
  identifier text,
  email text,
  actions_count bigint,
  input_tokens bigint,
  output_tokens bigint,
  last_used_at timestamptz
) language sql security definer as $$
  select
    f.identifier,
    u.email,
    count(*) as actions_count,
    coalesce(sum(f.input_tokens), 0) as input_tokens,
    coalesce(sum(f.output_tokens), 0) as output_tokens,
    max(f.used_at) as last_used_at
  from ai_feature_usage f
  left join auth.users u
    on f.identifier ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    and u.id = f.identifier::uuid
  group by f.identifier, u.email
  order by (coalesce(sum(f.input_tokens), 0) + coalesce(sum(f.output_tokens), 0)) desc, actions_count desc
  limit p_limit
$$;
