/**
 * lib/getUserPlan.ts
 *
 * Той самий запит/логіка, що вже була продубльована в lib/aiUsageLimit.ts
 * — винесено сюди (2026-09-30), бо Enterprise-вебхуки (ROADMAP-18)
 * потребують ту саму перевірку "чи юзер зараз на Enterprise" вдруге,
 * в іншому місці (app/api/account/alerts/route.ts + check-alerts.ts).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export type PlanTier = "free" | "pro" | "enterprise";

export async function getUserPlan(supabaseAdmin: SupabaseClient<any, any, any>, userId: string): Promise<PlanTier> {
  // Найсвіжіший рядок, не .eq("status","active") — checkout/create
  // вставляє новий рядок на кожну спробу оплати (включно з невдалими).
  const { data: sub } = await supabaseAdmin
    .from("subscriptions")
    .select("plan, status, current_period_end")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  // 'trialing' — 7-денний безкоштовний Pro-трайл при реєстрації
  // (20261001000000_pro_trial_on_signup.sql), той самий принцип "активний,
  // доки не минув current_period_end", що й 'cancelled' у стані грейс-періоду.
  const isPaid =
    sub?.status === "active" ||
    (sub?.status === "trialing" && !!sub.current_period_end && new Date(sub.current_period_end) > new Date()) ||
    (sub?.status === "cancelled" && !!sub.current_period_end && new Date(sub.current_period_end) > new Date());

  if (!isPaid) return "free";
  return sub?.plan === "enterprise" ? "enterprise" : "pro";
}
