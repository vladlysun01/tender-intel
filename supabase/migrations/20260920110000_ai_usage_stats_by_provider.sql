-- Постгрес не дає CREATE OR REPLACE змінити тип повернення існуючої
-- функції — спершу видаляємо старі версії (20260919190000).
drop function if exists get_ai_usage_stats();
drop function if exists get_ai_usage_by_client(int);

-- Free-тариф тепер на Gemini (дешевше), Pro/Enterprise на Claude —
-- попередні get_ai_usage_stats/get_ai_usage_by_client сумували токени
-- без розрізнення провайдера, тому "орієнтовна вартість" в адмінці
-- рахувалась би за ОДНІЄЮ ціною для обох, завищуючи Gemini-витрати
-- втричі. Розбивка по provider ('claude'|'gemini'), решта — та сама
-- логіка з 20260919190000_admin_ai_usage_stats.sql.
create or replace function get_ai_usage_stats()
returns table (
  actions_today bigint,
  actions_total bigint,
  claude_input_tokens_today bigint,
  claude_output_tokens_today bigint,
  claude_input_tokens_total bigint,
  claude_output_tokens_total bigint,
  gemini_input_tokens_today bigint,
  gemini_output_tokens_today bigint,
  gemini_input_tokens_total bigint,
  gemini_output_tokens_total bigint
) language sql security definer as $$
  select
    (select count(*) from ai_feature_usage where used_at > now() - interval '1 day'),
    (select count(*) from ai_feature_usage),
    (select coalesce(sum(input_tokens), 0) from ai_feature_usage where provider = 'claude' and used_at > now() - interval '1 day'),
    (select coalesce(sum(output_tokens), 0) from ai_feature_usage where provider = 'claude' and used_at > now() - interval '1 day'),
    (select coalesce(sum(input_tokens), 0) from ai_feature_usage where provider = 'claude'),
    (select coalesce(sum(output_tokens), 0) from ai_feature_usage where provider = 'claude'),
    (select coalesce(sum(input_tokens), 0) from ai_feature_usage where provider = 'gemini' and used_at > now() - interval '1 day'),
    (select coalesce(sum(output_tokens), 0) from ai_feature_usage where provider = 'gemini' and used_at > now() - interval '1 day'),
    (select coalesce(sum(input_tokens), 0) from ai_feature_usage where provider = 'gemini'),
    (select coalesce(sum(output_tokens), 0) from ai_feature_usage where provider = 'gemini')
$$;

create or replace function get_ai_usage_by_client(p_limit int default 50)
returns table (
  identifier text,
  email text,
  actions_count bigint,
  claude_input_tokens bigint,
  claude_output_tokens bigint,
  gemini_input_tokens bigint,
  gemini_output_tokens bigint,
  last_used_at timestamptz
) language sql security definer as $$
  select
    f.identifier,
    u.email,
    count(*) as actions_count,
    coalesce(sum(f.input_tokens) filter (where f.provider = 'claude'), 0) as claude_input_tokens,
    coalesce(sum(f.output_tokens) filter (where f.provider = 'claude'), 0) as claude_output_tokens,
    coalesce(sum(f.input_tokens) filter (where f.provider = 'gemini'), 0) as gemini_input_tokens,
    coalesce(sum(f.output_tokens) filter (where f.provider = 'gemini'), 0) as gemini_output_tokens,
    max(f.used_at) as last_used_at
  from ai_feature_usage f
  left join auth.users u
    on f.identifier ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    and u.id = f.identifier::uuid
  group by f.identifier, u.email
  order by (
    coalesce(sum(f.input_tokens) filter (where f.provider = 'claude'), 0) +
    coalesce(sum(f.output_tokens) filter (where f.provider = 'claude'), 0) +
    coalesce(sum(f.input_tokens) filter (where f.provider = 'gemini'), 0) +
    coalesce(sum(f.output_tokens) filter (where f.provider = 'gemini'), 0)
  ) desc, actions_count desc
  limit p_limit
$$;
