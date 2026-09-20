-- Єдиний реєстр боржників (Мін'юст, data.gov.ua, набір #29) — відкритий
-- датасет, оновлюється "негайно після внесення змін", без реєстрації.
-- Дослідження й вибір джерела — розмова з користувачем 2026-09-20,
-- продовження ЄДР-інтеграції (edr_extract).
--
-- На відміну від ЄДР (одна компанія = один запис), тут природне 1:N —
-- одна компанія може мати КІЛЬКА виконавчих проваджень одночасно, тому
-- окрема таблиця з edrpou як звичайним (не primary key) полем, а не
-- одна колонка як у edr_extract.
create table if not exists debtor_records (
  id uuid primary key default gen_random_uuid(),
  edrpou text not null,
  debtor_name text,
  vp_ordernum text,      -- номер виконавчого провадження (природний unique-ключ разом з edrpou)
  vd_cat text,           -- категорія стягнення ("заборгованість банку", "аліменти" тощо)
  org_name text,         -- орган державної виконавчої служби
  synced_at timestamptz not null default now(),
  unique (edrpou, vp_ordernum)
);

create index if not exists debtor_records_edrpou_idx on debtor_records(edrpou);

grant select on debtor_records to anon, authenticated;
