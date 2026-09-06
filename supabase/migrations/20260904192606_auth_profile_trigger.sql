-- ==========================================================================
-- Авторизація: user_profiles/subscriptions/alert_rules/ai_bid_drafts уже
-- посилались на auth.users і мали RLS-політики на auth.uid(), але в
-- застосунку не було жодної форми входу — ці таблиці були мертвим кодом.
-- Тепер є /login (email+пароль і Google), тож потрібен лише тригер, що
-- автоматично створює user_profiles одразу після реєстрації в auth.users
-- (стандартний Supabase-патерн — інакше user_profiles довелось би
-- заповнювати вручну з клієнта).
-- ==========================================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.user_profiles (id) values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
