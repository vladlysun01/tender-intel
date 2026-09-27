/**
 * lib/referrals.ts
 *
 * Реферальна програма — перенесено з робочого референсу TeacherPlan
 * (той самий lib/referrals.ts там), адаптовано під модель tender-intel:
 * замість "кредитів" (споживчої валюти, якої тут нема) — REWARD_DAYS
 * безкоштовного Pro для ОБОХ сторін (referrer і referred), подовжуючи
 * subscriptions.current_period_end.
 *
 * Усі функції очікують клієнт Supabase зі service role (обхід RLS) —
 * атрибуція і нагорода лишаються виключно серверною операцією
 * (user_profiles.referral_code/referred_by заблоковані для
 * authenticated на рівні GRANT, міграція 20260924020000_referrals.sql).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

// Без символів, які легко сплутати голосом/на письмі: 0/O, 1/I.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 7;

// Скільки днів Pro отримує КОЖНА сторона після ПЕРШОЇ успішної оплати
// реферала — і сам реферал (у додаток до оплаченого місяця), і реферер
// (навіть якщо в нього зараз безкоштовний Basic — отримує спробувати Pro).
export const REFERRAL_REWARD_DAYS = 14;

function randomCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

const SITE_URL = process.env.SITE_URL ?? "https://www.tender-intel.com";

export function referralLinkFor(code: string): string {
  // На /login?mode=signup, а не на головну — той самий принцип, що вже
  // є для трафіку з розширення (redirect у /login): менше кроків до
  // реєстрації для людини, що вже прийшла за рекомендацією.
  return `${SITE_URL}/login?mode=signup&ref=${code}`;
}

/**
 * Повертає referral_code користувача, генеруючи й зберігаючи при
 * першому зверненні. user_profiles рядок міг ще не існувати (лениво
 * створюється в account/page.tsx saveProfile) — upsert-подібна логіка
 * враховує обидва випадки.
 */
export async function getOrCreateReferralCode(admin: SupabaseClient, userId: string): Promise<string> {
  const { data: existing } = await admin.from("user_profiles").select("referral_code").eq("id", userId).maybeSingle();
  if (existing?.referral_code) return existing.referral_code;

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomCode();
    // upsert: рядок user_profiles може ще не існувати для нового користувача.
    const { data, error } = await admin
      .from("user_profiles")
      .upsert({ id: userId, referral_code: code }, { onConflict: "id", ignoreDuplicates: false })
      .select("referral_code")
      .maybeSingle();

    if (!error && data?.referral_code === code) return code;

    // Колізія коду (unique violation) або паралельний виклик уже
    // встановив інший код — перечитуємо перед наступною спробою.
    const { data: recheck } = await admin.from("user_profiles").select("referral_code").eq("id", userId).maybeSingle();
    if (recheck?.referral_code) return recheck.referral_code;
  }

  throw new Error("Не вдалося згенерувати реферальний код");
}

/**
 * Фіксує, хто кого запросив. Викликається при кожному вході (SIGNED_IN
 * у app/login/page.tsx) — безпечно й для вже атрибутованих: нічого не
 * робить, якщо: коду не існує, "запросити самого себе", або в
 * користувача вже є referred_by (перша атрибуція виграє).
 */
export async function attributeReferral(
  admin: SupabaseClient,
  newUserId: string,
  refCode: string
): Promise<{ attributed: boolean; reason?: string }> {
  if (!refCode) return { attributed: false, reason: "no_code" };

  const { data: referrer } = await admin.from("user_profiles").select("id").eq("referral_code", refCode).maybeSingle();
  if (!referrer) return { attributed: false, reason: "code_not_found" };
  if (referrer.id === newUserId) return { attributed: false, reason: "self_referral" };

  // Рядок referred-користувача може ще не існувати — upsert замість update.
  const { data: updated, error } = await admin
    .from("user_profiles")
    .update({ referred_by: referrer.id })
    .eq("id", newUserId)
    .is("referred_by", null) // перша атрибуція виграє
    .select("id")
    .maybeSingle();

  if (error || !updated) {
    // Або рядка ще нема (новий юзер), або referred_by вже проставлено.
    const { data: existing } = await admin.from("user_profiles").select("id, referred_by").eq("id", newUserId).maybeSingle();
    if (existing) return { attributed: false, reason: "already_attributed" };

    const { error: insertError } = await admin.from("user_profiles").insert({ id: newUserId, referred_by: referrer.id });
    if (insertError) return { attributed: false, reason: "insert_failed" };
  }

  const { error: insertError } = await admin.from("referrals").insert({
    referrer_id: referrer.id,
    referred_id: newUserId,
    status: "pending",
    reward_days: REFERRAL_REWARD_DAYS,
  });
  if (insertError) {
    console.error("❌ Не вдалося створити рядок referrals:", insertError);
  }

  return { attributed: true };
}

/**
 * Додає N днів безкоштовного Pro користувачу — подовжує вже активну
 * підписку (від пізнішої з "зараз" чи поточного current_period_end, щоб
 * не втратити вже оплачений час) або створює нову, якщо підписки ще
 * нема (безкоштовний Basic-користувач куштує Pro). Не понижує Enterprise
 * до Pro, якщо користувач уже на вищому тарифі.
 */
async function grantBonusDays(admin: SupabaseClient, userId: string, days: number): Promise<void> {
  const { data: sub } = await admin
    .from("subscriptions")
    .select("id, plan, current_period_end")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const now = Date.now();
  const msPerDay = 86400000;

  if (sub) {
    const currentEndMs = sub.current_period_end ? new Date(sub.current_period_end).getTime() : 0;
    const base = currentEndMs > now ? currentEndMs : now;
    const newEnd = new Date(base + days * msPerDay).toISOString();
    await admin
      .from("subscriptions")
      .update({
        status: "active",
        plan: sub.plan === "enterprise" ? "enterprise" : "pro",
        current_period_end: newEnd,
        updated_at: new Date().toISOString(),
      })
      .eq("id", sub.id);
  } else {
    await admin.from("subscriptions").insert({
      user_id: userId,
      plan: "pro",
      status: "active",
      current_period_end: new Date(now + days * msPerDay).toISOString(),
    });
  }
}

/**
 * Викликається з webhooks/wayforpay ПІСЛЯ того, як підписку вже
 * позначено 'active'. Нагороджує реферера й реферала бонусними днями
 * Pro, якщо це справді ПЕРША успішна оплата реферала (не черговий
 * регулярний платіж) і бонус ще не видавався.
 */
export async function maybeRewardReferral(admin: SupabaseClient, paidUserId: string): Promise<void> {
  const { count: approvedPayments } = await admin
    .from("payment_events")
    .select("id", { count: "exact", head: true })
    .eq("user_id", paidUserId)
    .eq("transaction_status", "Approved");

  if ((approvedPayments ?? 0) !== 1) return; // не перша оплата — бонус уже або видано, або не належить

  const { data: referral } = await admin
    .from("referrals")
    .select("id, referrer_id, referred_id, status, reward_days")
    .eq("referred_id", paidUserId)
    .eq("status", "pending")
    .maybeSingle();

  if (!referral) return; // немає реферера або бонус уже видано

  // Атомарний "захват" рядка — умовний UPDATE status='pending' гарантує,
  // що нагородити зможе лише один паралельний виклик вебхука.
  const { data: claimed } = await admin
    .from("referrals")
    .update({ status: "rewarded", rewarded_at: new Date().toISOString() })
    .eq("id", referral.id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();

  if (!claimed) return; // хтось інший вже забрав цю нагороду

  const days = referral.reward_days ?? REFERRAL_REWARD_DAYS;
  await grantBonusDays(admin, referral.referrer_id, days);
  await grantBonusDays(admin, referral.referred_id, days);

  console.log(`🎁 Реферальний бонус нараховано: реферер ${referral.referrer_id}, реферал ${referral.referred_id}, по ${days} дн. Pro`);
}
