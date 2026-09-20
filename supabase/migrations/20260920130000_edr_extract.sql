-- Витяг з відкритого датасету ЄДР (data.gov.ua, "Юридичні особи" — UO.xml,
-- ~2 млн записів, оновлюється щотижня) — керівник, засновники, бенефіціари,
-- статус, банкрутство/припинення. Зіставляємо ЛИШЕ компанії, які вже є в
-- нашій базі (companies.edrpou) — імпортувати всі ~2 млн записів ЄДР сенсу
-- немає, нас цікавлять тільки учасники Prozorro-тендерів, яких ми вже
-- бачили. Синк — scripts/sync-edr.ts, щотижневий GitHub Actions cron
-- (.github/workflows/edr-sync.yml), той самий підхід, що check-alerts.ts.
--
-- Без RLS — та сама конвенція, що companies/buyers/tenders (публічні дані
-- держреєстру, не персональні дані користувачів нашого сервісу).
create table if not exists edr_extract (
  edrpou text primary key,
  name text,
  stan text,                    -- STAN: статус суб'єкта ("зареєстровано" тощо)
  director_name text,           -- перший запис із SIGNERS (керівник/підписант)
  founders text,                -- усі FOUNDER, об'єднані через "; "
  beneficiaries text,           -- усі BENEFICIARY, об'єднані через "; "
  is_terminated boolean not null default false,
  termination_info text,        -- TERMINATED_INFO як є (дата; номер; причина)
  bankruptcy_info text,         -- BANKRUPTCY_READJUSTMENT_INFO (ліквідатор, строк вимог кредиторів)
  registration_info text,       -- REGISTRATION як є
  synced_at timestamptz not null default now()
);

create index if not exists edr_extract_synced_idx on edr_extract(synced_at);

grant select on edr_extract to anon, authenticated;
