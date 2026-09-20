-- "Статейник" — запит користувача 2026-09-20: замість generic AI-текстів
-- (як у сторонньому "скіллі" на 100+ статей/міс, від якого користувач сам
-- відмовився через ризик спаму) — дата-журналістика на ВЛАСНИХ даних
-- TenderIntel (тендери, ЄДР, реєстр боржників, ризик-сигнали), яких нема
-- в жодного конкурента. kind розділяє "новини" (тижневі огляди,
-- розслідування на свіжих даних — швидко втрачають актуальність) і
-- "статті" (евергрін-пояснювалки — поки не генеруємо, але поле готове).
--
-- Схвалення вручну (запит користувача): AI генерує чернетки статусом
-- 'draft', адмін отримує лист і апрувить/відхиляє в /admin/articles —
-- на сайт напряму нічого не йде.
create table if not exists articles (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('news', 'article')),
  slug text not null unique,
  title text not null,
  excerpt text,
  content text not null, -- легкий markdown (## заголовки, **жирний**, - списки) — рендериться app/ArticleBody.tsx, без сирого HTML
  related_tender_ids uuid[],
  related_company_ids uuid[],
  data_snapshot jsonb, -- сирі цифри, які пішли в промпт — для аудиту/дебагу генерації
  status text not null default 'draft' check (status in ('draft', 'published', 'rejected')),
  generator text, -- напр. "weekly_digest" / "risk_investigation" / "bankrupt_winners" — який генератор створив
  reviewed_by text,
  generated_at timestamptz not null default now(),
  published_at timestamptz
);

create index if not exists articles_public_listing_idx on articles (kind, status, published_at desc);

alter table articles enable row level security;

-- Публічно видно ЛИШЕ опубліковане — навіть якщо публічна сторінка колись
-- забуде додати .eq("status","published") у запиті, RLS не віддасть
-- чернетки. Записи — лише через service role (скрипт генерації, admin API),
-- який RLS обходить, тому insert/update-політик для anon/authenticated
-- свідомо нема (той самий підхід, що обходить FOR INSERT-баг з пам'яті
-- проєкту — просто не даємо цій ролі права писати).
create policy "articles_public_read_published" on articles
  for select using (status = 'published');

grant select on articles to anon, authenticated;
