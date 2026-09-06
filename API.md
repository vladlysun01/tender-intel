# TenderIntel API (enterprise-тариф)

Публічний REST API для клієнтів, яким потрібно тягнути дані TenderIntel у власні системи.

## Видача ключа клієнту

Поки без self-service — видається вручну через Supabase SQL Editor:

```sql
insert into api_keys (key, client_name, tier)
values (encode(gen_random_bytes(24), 'hex'), 'Назва Клієнта', 'basic'); -- 'basic' | 'pro' | 'enterprise'
```

Скопіювати значення колонки `key` з результату — це і є ключ, який клієнт передає в заголовку `X-API-Key`.

Щоб деактивувати ключ (не видаляючи історію запитів):
```sql
update api_keys set is_active = false where key = '...';
```

## Ліміти по тарифу (запитів/добу)

| Тариф        | Ліміт/добу |
|--------------|-----------:|
| basic        | 200        |
| pro          | 2 000      |
| enterprise   | 100 000    |

Ліміт рахується ковзним вікном 24 години (не календарна доба). Перевищення — `429` з поясненням.

## Автентифікація

Кожен запит — заголовок:
```
X-API-Key: <ключ клієнта>
```
Без ключа або з недійсним/неактивним ключем — `401`.

## Ендпоінти

### `GET /api/v1/tenders`

Параметри (усі опційні): `category`, `cpv_code`, `status`, `region`, `min_value`, `limit` (за замовчуванням 50, максимум 200), `offset`.

```bash
curl "https://<домен>/api/v1/tenders?category=Медичне+обладнання&min_value=100000&limit=20" \
  -H "X-API-Key: <ключ>"
```

### `GET /api/v1/companies`

Параметри (усі опційні): `name` (пошук за підрядком), `edrpou`, `region`, `limit`, `offset`.

```bash
curl "https://<домен>/api/v1/companies?region=Львівська+область&limit=20" \
  -H "X-API-Key: <ключ>"
```

### Формат відповіді

```json
{
  "data": [ ... ],
  "pagination": { "limit": 50, "offset": 0, "total": 1805 },
  "tier": "basic"
}
```

## Реалізація

- `lib/apiAuth.ts` — перевірка ключа, денний ліміт (`api_request_log`), інкремент `requests_count`
- `api_keys`/`api_request_log` — під RLS без policy, доступ лише через service role (див. `supabase/migrations/20260904195854_api_tier.sql`)
