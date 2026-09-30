-- ==========================================================================
-- "Календар дедлайнів" v1 (2026-09-30, ROADMAP-18, ідея №3) — підписка
-- на живий ICS-фід (Google Calendar/Apple Calendar), а не одноразовий
-- файл: дедлайни з Bid Pipeline (saved_tenders) автоматично з'являються
-- в календарі й далі самі оновлюються, коли користувач додає/прибирає
-- тендери з конвеєра — без жодної ручної дії після першої підписки.
--
-- calendar_token — окремий секрет на юзера (не user_id!), бо посилання
-- на ICS-фід буде публічним URL без автентифікації (так працює
-- webcal-підписка в Google/Apple Calendar — вони не вміють слати
-- Authorization-заголовки). user_id угадати тривіально, токен — ні.
-- ==========================================================================

alter table user_profiles add column if not exists calendar_token uuid not null default gen_random_uuid();

create unique index if not exists user_profiles_calendar_token_idx on user_profiles (calendar_token);

-- Лише "ще не прийняте рішення" — saved/preparing/reviewing. Після
-- submitted/won/lost дедлайн подачі вже не актуальний для нагадування.
create or replace function get_calendar_deadlines(p_token uuid)
returns table (
  tender_id text,
  title text,
  deadline timestamptz,
  buyer_name text,
  status text
)
language sql stable as $$
  select t.id, t.title, t.deadline, b.name, st.status
  from user_profiles up
  join saved_tenders st on st.user_id = up.id
  join tenders t on t.id = st.tender_id
  left join buyers b on b.id = t.buyer_id
  where up.calendar_token = p_token
    and st.status in ('saved', 'preparing', 'reviewing')
    and t.deadline is not null
    and st.team_id is null
  order by t.deadline asc
$$;

grant execute on function get_calendar_deadlines(uuid) to anon, authenticated, service_role;
