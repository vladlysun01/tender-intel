/**
 * lib/aiUsageLimit.ts
 *
 * Ліміт AI-дій на добу — до цього не існував НІДЕ (знайдено автономним
 * аудитом 2026-09-15, див. коментар у міграції
 * 20260915000000_ai_free_tier_limit.sql): generate-draft/analyze-documents
 * були повністю безлімітні для будь-кого, залогіненого чи ні, платного чи
 * ні. Це прибирає єдину реальну причину платити за Pro.
 *
 * 2026-09-19 (за проханням користувача, "щоб не було такого що заплатив
 * за Pro а витратив токенів на Enterprise"): Pro/Enterprise раніше знімали
 * ліміт ПОВНІСТЮ (жодної стелі) і навіть не логувались у ai_feature_usage —
 * нуль видимості й нуль захисту від скрипта, що б'є по чужому/зламаному
 * Pro-акаунту. Тепер платні тарифи теж мають стелю — щедру (жодна реальна
 * людина органічно її не досягне, див. lib/ai-economics.md), але скінченну
 * — і завжди логуються з тегом tier, щоб бачити реальне використання.
 *
 * Активна Pro-підписка (subscriptions.status = 'active') підіймає ліміт
 * до PRO_DAILY_LIMIT, Enterprise — до ENTERPRISE_DAILY_LIMIT. 'cancelled'
 * теж підіймає ліміт, АЛЕ лише до current_period_end — самостійне
 * скасування (/api/subscription/cancel) зупиняє МАЙБУТНІ списання, не
 * забирає вже оплачений період. Інакше — FREE_DAILY_LIMIT дій на добу,
 * облік по user_id (залогінений) або по IP (анонімний, "ip:x.x.x.x" —
 * грубий захист, NAT/спільна мережа можуть ділити ліміт, це прийнятно
 * для безкоштовного тарифу).
 *
 * СВІДОМО "fail-open": якщо таблиця ai_feature_usage ще не створена
 * (міграція не виконана) чи запит до неї впав з будь-якої причини — НЕ
 * блокуємо користувача, просто не рахуємо ліміт цього разу. Платний
 * функціонал не повинен ламатись через збій облікової таблиці.
 */

import { NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";

export const FREE_DAILY_LIMIT = 5;
// Щедро вище за будь-яке реальне органічне використання (див.
// lib/ai-economics.md — реалістичний "важкий" користувач Pro виходить
// ~50-80 AI-дій/добу) — це технічний запобіжник проти скрипта/зловживання/
// зламаного акаунту, а не реальна стеля для платного клієнта.
export const PRO_DAILY_LIMIT = 300;
export const ENTERPRISE_DAILY_LIMIT = 600; // вище — Enterprise ділиться командою

export type AiTier = "free" | "pro" | "enterprise";

export type UsageCheckResult =
  | { allowed: true; isPro: boolean; tier: AiTier; remaining: number | null; usageRowId: string | null }
  | { allowed: false; isPro: boolean; tier: AiTier; remaining: 0 };

/**
 * Дописує реальні токени (usage.input_tokens/output_tokens з callClaude
 * АБО callGemini) у вже вставлений checkAndRecordAiUsage рядок — окремим
 * кроком, бо на момент запису рядка (до виклику AI, щоб рахувати проти
 * ліміту ще до втрати грошей на генерацію) токенів ще не існує. provider
 * ('claude'|'gemini') — з 2026-09-20, коли free-тариф перейшов на Gemini
 * (дешевше), а Pro/Enterprise лишились на Claude: без цього поля
 * адмінка не змогла б порахувати вартість правильно (різні $/токен).
 * Fire-and-forget за задумом викликача: не варто валити відповідь
 * користувачу через збій запису статистики.
 */
export async function updateAiUsageTokens(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: SupabaseClient<any, any, any>,
  usageRowId: string | null,
  inputTokens: number,
  outputTokens: number,
  provider: "claude" | "gemini"
): Promise<void> {
  if (!usageRowId) return;
  try {
    await supabaseAdmin.from("ai_feature_usage").update({ input_tokens: inputTokens, output_tokens: outputTokens, provider }).eq("id", usageRowId);
  } catch (err) {
    console.warn("updateAiUsageTokens: не вдалось записати токени, пропускаю:", err);
  }
}

function getIdentifier(req: NextRequest, userId: string | null): string {
  if (userId) return userId;
  const fwd = req.headers.get("x-forwarded-for");
  const ip = fwd ? fwd.split(",")[0].trim() : req.headers.get("x-real-ip") ?? "unknown";
  return `ip:${ip}`;
}

/**
 * Варіант checkAndRecordAiUsage для Telegram-вебхука (ROADMAP-14) — там
 * немає NextRequest реального кінцевого користувача (запит завжди йде від
 * серверів Telegram, не від людини), тож "ip:x.x.x.x" з getIdentifier()
 * рахував би ВСІХ користувачів бота як одного анонімного клієнта. Замість
 * IP — chat_id Telegram-чату як ідентифікатор ("tg:123456"), той самий
 * FREE_DAILY_LIMIT і та сама таблиця ai_feature_usage (одна спільна
 * статистика/економіка AI-дій, не окрема система обліку лише для
 * Telegram). Логін/тарифи для Telegram-контексту поки не існують — усі
 * рахуються як free tier.
 */
export async function checkAndRecordTelegramAiUsage(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: SupabaseClient<any, any, any>,
  chatId: number,
  feature: "generate_draft" | "analyze_documents" | "tender_chat"
): Promise<UsageCheckResult> {
  try {
    const identifier = `tg:${chatId}`;
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    const { count, error: countError } = await supabaseAdmin
      .from("ai_feature_usage")
      .select("id", { count: "exact", head: true })
      .eq("identifier", identifier)
      .gte("used_at", since);

    if (countError) {
      console.warn("checkAndRecordTelegramAiUsage: не вдалось перевірити ліміт, пропускаю (fail-open):", countError.message);
      return { allowed: true, isPro: false, tier: "free", remaining: null, usageRowId: null };
    }

    if ((count ?? 0) >= FREE_DAILY_LIMIT) {
      return { allowed: false, isPro: false, tier: "free", remaining: 0 };
    }

    const { data: inserted } = await supabaseAdmin.from("ai_feature_usage").insert({ identifier, feature, tier: "free" }).select("id").single();
    return { allowed: true, isPro: false, tier: "free", remaining: FREE_DAILY_LIMIT - (count ?? 0) - 1, usageRowId: inserted?.id ?? null };
  } catch (err) {
    console.warn("checkAndRecordTelegramAiUsage: неочікувана помилка, пропускаю (fail-open):", err);
    return { allowed: true, isPro: false, tier: "free", remaining: null, usageRowId: null };
  }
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
    let tier: "free" | "pro" | "enterprise" = "free";
    let limit = FREE_DAILY_LIMIT;

    if (userId) {
      // Найсвіжіший рядок, не .eq("status","active").maybeSingle() —
      // checkout/create вставляє новий рядок на кожну спробу оплати
      // (включно з невдалими), тож фільтр лише за статусом і без
      // сортування міг би зловити старий "active" запис або впасти на
      // кількох збіжних рядках.
      const { data: sub } = await supabaseAdmin
        .from("subscriptions")
        .select("plan, status, current_period_end")
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      // 'trialing' — 7-денний безкоштовний Pro-трайл при реєстрації
      // (20261001000000_pro_trial_on_signup.sql), той самий патерн
      // "активний, доки не минув current_period_end", що й грейс-період
      // 'cancelled' нижче.
      const isPaid =
        sub?.status === "active" ||
        (sub?.status === "trialing" && !!sub.current_period_end && new Date(sub.current_period_end) > new Date()) ||
        (sub?.status === "cancelled" && !!sub.current_period_end && new Date(sub.current_period_end) > new Date());
      if (isPaid) {
        tier = sub?.plan === "enterprise" ? "enterprise" : "pro";
        limit = tier === "enterprise" ? ENTERPRISE_DAILY_LIMIT : PRO_DAILY_LIMIT;
      }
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
      return { allowed: true, isPro: tier !== "free", tier, remaining: null, usageRowId: null };
    }

    if ((count ?? 0) >= limit) {
      if (tier !== "free") {
        // Це вже не звичайне використання — платний акаунт вибив щедру
        // технічну стелю. Вартий уваги сигнал (можливий зламаний ключ/
        // скрипт), тому лишаємо слід у логах Vercel, а не просто тихо
        // повертаємо 429.
        console.warn(`checkAndRecordAiUsage: ${tier}-акаунт ${identifier} вибив стелю ${limit}/добу`);
      }
      return { allowed: false, isPro: tier !== "free", tier, remaining: 0 };
    }

    const { data: inserted } = await supabaseAdmin.from("ai_feature_usage").insert({ identifier, feature, tier }).select("id").single();
    return {
      allowed: true,
      isPro: tier !== "free",
      tier,
      remaining: tier === "free" ? limit - (count ?? 0) - 1 : null,
      usageRowId: inserted?.id ?? null,
    };
  } catch (err) {
    console.warn("checkAndRecordAiUsage: неочікувана помилка, пропускаю (fail-open):", err);
    return { allowed: true, isPro: false, tier: "free", remaining: null, usageRowId: null };
  }
}
