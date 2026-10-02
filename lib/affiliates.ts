/**
 * lib/affiliates.ts
 *
 * Грошова партнерська програма (запит користувача 2026-10-02) — окрема
 * від lib/referrals.ts (peer-реферали, безкоштовні дні для ОБОХ сторін).
 * Тут зовнішні партнери (тендерні консультанти, автори курсів з
 * Prozorro, галузеві спільноти) отримують % РЕАЛЬНИХ ГРОШЕЙ з кожного
 * платежу приведеного клієнта, поки той платить (recurring).
 *
 * Усі функції очікують клієнт Supabase зі service role — affiliates/
 * affiliate_attributions/affiliate_commissions мають RLS без жодної
 * policy (service role-only), так само як subscriptions/payment_events.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Фіксує, хто привів нового користувача. Викликається при кожному вході
 * (SIGNED_IN у app/login/page.tsx), безпечно для вже атрибутованих —
 * перша атрибуція виграє, не перезаписує.
 */
export async function attributeAffiliate(
  admin: SupabaseClient,
  userId: string,
  affCode: string
): Promise<{ attributed: boolean; reason?: string }> {
  if (!affCode) return { attributed: false, reason: "no_code" };

  const { data: affiliate } = await admin
    .from("affiliates")
    .select("id, active")
    .eq("code", affCode)
    .maybeSingle();
  if (!affiliate) return { attributed: false, reason: "code_not_found" };
  if (!affiliate.active) return { attributed: false, reason: "inactive" };

  const { data: existing } = await admin
    .from("affiliate_attributions")
    .select("user_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (existing) return { attributed: false, reason: "already_attributed" };

  const { error } = await admin
    .from("affiliate_attributions")
    .insert({ user_id: userId, affiliate_id: affiliate.id });
  if (error) {
    // Найімовірніше — паралельний виклик уже вставив рядок (unique
    // violation на user_id) — не помилка, просто програли гонку.
    return { attributed: false, reason: "race_lost" };
  }

  return { attributed: true };
}

/**
 * Нараховує комісію партнеру за ОДИН успішний платіж — викликається з
 * вебхуків LiqPay/WayForPay ПІСЛЯ того, як платіж залоговано в
 * payment_events. На відміну від referrals (одноразовий бонус за першу
 * оплату), тут кожен місяць оплати — окрема комісія, поки це дозволяє
 * commission_months (NULL = без обмеження).
 */
export async function recordAffiliateCommission(
  admin: SupabaseClient,
  userId: string,
  orderReference: string,
  amount: number,
  plan: string | null
): Promise<void> {
  const { data: attribution } = await admin
    .from("affiliate_attributions")
    .select("affiliate_id")
    .eq("user_id", userId)
    .maybeSingle();
  if (!attribution) return; // цього клієнта не привів жоден партнер

  const { data: affiliate } = await admin
    .from("affiliates")
    .select("id, commission_pct, commission_months, active")
    .eq("id", attribution.affiliate_id)
    .maybeSingle();
  if (!affiliate || !affiliate.active) return;

  if (affiliate.commission_months != null) {
    const { count } = await admin
      .from("affiliate_commissions")
      .select("id", { count: "exact", head: true })
      .eq("affiliate_id", affiliate.id)
      .eq("user_id", userId);
    if ((count ?? 0) >= affiliate.commission_months) return; // вікно комісії вичерпано
  }

  const commissionAmount = Math.round(amount * (affiliate.commission_pct / 100) * 100) / 100;

  const { error } = await admin.from("affiliate_commissions").insert({
    affiliate_id: affiliate.id,
    user_id: userId,
    order_reference: orderReference,
    plan,
    amount,
    commission_amount: commissionAmount,
  });
  // unique(affiliate_id, order_reference) — повторний вебхук-ретрай для
  // того самого платежу мовчки ігнорується (ON CONFLICT не потрібен,
  // досить просто не вважати unique violation помилкою виклику).
  if (error && error.code !== "23505") {
    console.error("affiliates: не вдалось записати комісію:", error);
  }
}
