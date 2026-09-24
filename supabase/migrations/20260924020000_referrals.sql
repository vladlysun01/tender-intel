-- Реферальна програма — перенесено з робочого референсу TeacherPlan
-- (lib/referrals.ts там), адаптовано під модель tender-intel: замість
-- "кредитів" нагорода — дні безкоштовного Pro (subscriptions.
-- current_period_end подовжується), бо тут немає споживчої валюти.
--
-- referral_code/referred_by додаються в user_profiles (аналог
-- TeacherPlan-івського profiles). ОДРАЗУ лок-даун колонок (той самий
-- клас проблеми, що закрито сьогодні двічі в TeacherPlan-profiles і
-- tender-intel-teams): user_profiles має "FOR ALL USING (auth.uid()=id)"
-- без WITH CHECK — без явного revoke хтось міг би виставити собі
-- referred_by на будь-кого напряму через REST і зловживати нагородою.
alter table user_profiles add column if not exists referral_code text unique;
alter table user_profiles add column if not exists referred_by uuid references auth.users(id);

revoke insert (referral_code, referred_by) on user_profiles from authenticated;
revoke update (referral_code, referred_by) on user_profiles from authenticated;

create table if not exists referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references auth.users(id) on delete cascade,
  referred_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending', -- pending | rewarded
  reward_days int not null default 14,
  created_at timestamptz not null default now(),
  rewarded_at timestamptz,
  unique (referred_id) -- перша атрибуція виграє; один реферал = один реферер
);
create index if not exists idx_referrals_referrer on referrals (referrer_id);

alter table referrals enable row level security;

-- Лише перегляд власних запрошень — вставка/нагорода виключно
-- service-role (той самий принцип, що й team_invites/team_members).
create policy "referrer can view own referrals" on referrals
  for select using (referrer_id = auth.uid());

grant select on referrals to authenticated;

NOTIFY pgrst, 'reload schema';
