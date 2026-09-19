/**
 * lib/aiUsageLimit.ts
 *
 * Ліміт безкоштовних AI-дій на добу — до цього не існував НІДЕ (знайдено
 * автономним аудитом 2026-09-15, див. коментар у міграції
 * 20260915000000_ai_free_tier_limit.sql): generate-draft/analyze-documents
 * були повністю безлімітні для будь-кого, залогіненого чи ні, платного чи
 * ні. Це прибирає єдину реальну причину платити за Pro.
 *
 * Активна Pro-підписка (subscriptions.status = 'active') знімає ліміт
 * повністю. 'cancelled' теж знімає ліміт, АЛЕ лише до current_period_end
 * — самостійне скасування (/api/subscription/cancel) зупиняє МАЙБУТНІ
 * списання, не забирає вже оплачений період, тож Pro має лишатись
 * активним до його кінця. Інакше — FREE_DAILY_LIMIT дій на добу, облік
 * по user_id (залогінений) або по IP (анонімний, "ip:x.x.x.x" — грубий
 * захист, NAT/спільна мережа можуть ділити ліміт, це прийнятно для
 * безкоштовного тарифу).
 *
 * СВІДОМО "fail-open": якщо таблиця ai_feature_usage ще не створена
 * (міграція не виконана) чи запит до неї впав з будь-якої причини — НЕ
 * блокуємо користувача, просто не рахуємо ліміт цього разу. Платний
 * функціонал не повинен ламатись через збій облікової таблиці.
 */

import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";

export const FREE_DAILY_LIMIT = 5;

export type UsageCheckResult =
  | { allowed: true; isPro: boolean; remaining: number | null }
  | { allowed: false; isPro: false; remaining: 0 };

function getIdentifier(req: NextRequest, userId: string | null): string {
  if (userId) return userId;
  const fwd = req.headers.get("x-forwarded-for");
  const ip = fwd ? fwd.split(",")[0].trim() : req.headers.get("x-real-ip") ?? "unknown";
  return `ip:${ip}`;
}

/**
 * Перевіряє ліміт і, якщо дозволено, одразу записує використання (щоб не
 * робити окремий виклик "consume" — уникаємо гонки між перевіркою і
 * фактичною AI-генерацією, яка й так недешева).
 */
export async function checkAndRecordAiUsage(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: SupabaseClient<any, any, any>,
  req: NextRequest,
  feature: "generate_draft" | "analyze_documents" | "tender_chat",
  userId: string | null
): Promise<UsageCheckResult> {
  try {
    if (userId) {
      // Найсвіжіший рядок, не .eq("status","active").maybeSingle() —
      // checkout/create вставляє новий рядок на кожну спробу оплати
      // (включно з невдалими), тож фільтр лише за статусом і без
      // сортування міг би зловити старий "active" запис або впасти на
      // кількох збіжних рядках.
      const { data: sub } = await supabaseAdmin
        .from("subscriptions")
        .select("status, current_period_end")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const isPro =
        sub?.status === "active" ||
        (sub?.status === "cancelled" && !!sub.current_period_end && new Date(sub.current_period_end) > new Date());
      if (isPro) return { allowed: true, isPro: true, remaining: null };
    }

    const identifier = getIdentifier(req, userId);
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const { count, error: countError } = await supabaseAdmin
      .from("ai_feature_usage")
      .select("id", { count: "exact", head: true })
      .eq("identifier", identifier)
      .gte("used_at", since);

    if (countError) {
      // Таблиця ще не створена (міграція не виконана) чи інша транзиентна
      // помилка — не блокуємо платний функціонал через це.
      console.warn("checkAndRecordAiUsage: не вдалось перевірити ліміт, пропускаю (fail-open):", countError.message);
      return { allowed: true, isPro: false, remaining: null };
    }

    if ((count ?? 0) >= FREE_DAILY_LIMIT) {
      return { allowed: false, isPro: false, remaining: 0 };
    }

    await supabaseAdmin.from("ai_feature_usage").insert({ identifier, feature });
    return { allowed: true, isPro: false, remaining: FREE_DAILY_LIMIT - (count ?? 0) - 1 };
  } catch (err) {
    console.warn("checkAndRecordAiUsage: неочікувана помилка, пропускаю (fail-open):", err);
    return { allowed: true, isPro: false, remaining: null };
  }
}
