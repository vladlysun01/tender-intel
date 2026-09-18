-- ==========================================================================
-- sale_watches мав ту саму форму, що базова company_watches (без
-- frequency) — а company_watches насправді вже давно розширили
-- frequency/last_digest_sent_at пізнішою міграцією. Наздоганяємо одразу,
-- а не через ще одну поправку.
-- ==========================================================================
alter table public.sale_watches
  add column if not exists frequency text not null default 'instant',
  add column if not exists last_digest_sent_at timestamptz;

NOTIFY pgrst, 'reload schema';
