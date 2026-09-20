-- Реальний баг, знайдений 2026-09-21: /admin показував НУЛІ по всіх
-- показниках (усі 4 RPC у /api/admin/stats виконуються через Promise.all,
-- одна помилка валить увесь роут у 500 — фронтенд це тихо малював як
-- нулі замість помилки). Причина — get_ai_usage_by_client
-- (20260920110000): "f.identifier ~ '^...uuid-regex...$' and
-- u.id = f.identifier::uuid" — regex-перевірка ПЕРЕД кастом мала б
-- захищати не-UUID identifier (напр. "ip:185.242.25.62" — анонімний
-- клієнт за IP з aiUsageLimit.ts), але Postgres НЕ гарантує порядок
-- обчислення умов в AND/ON, планувальник міг застосувати ::uuid до рядка,
-- де regex не пройшов → "invalid input syntax for type uuid".
--
-- Правильний фікс — CASE, який Postgres ГАРАНТОВАНО обчислює по порядку
-- (на відміну від AND).
drop function if exists get_ai_usage_by_client(int);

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
    on u.id = (
      case when f.identifier ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
        then f.identifier::uuid
        else null
      end
    )
  group by f.identifier, u.email
  order by (
    coalesce(sum(f.input_tokens) filter (where f.provider = 'claude'), 0) +
    coalesce(sum(f.output_tokens) filter (where f.provider = 'claude'), 0) +
    coalesce(sum(f.input_tokens) filter (where f.provider = 'gemini'), 0) +
    coalesce(sum(f.output_tokens) filter (where f.provider = 'gemini'), 0)
  ) desc, actions_count desc
  limit p_limit
$$;
