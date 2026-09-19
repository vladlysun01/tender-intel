/**
 * app/api/admin/stats/route.ts
 *
 * Агрегована статистика для /admin — тільки для email зі списку ADMIN_EMAILS.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, adminSupabaseAdmin } from "@/lib/admin";

// Ціна Claude Haiku 4.5 (lib/anthropic.ts, CLAUDE_MODEL) — $1/$5 за 1М
// вх./вих. токенів. Рахуємо орієнтовну вартість тут, а не в SQL, щоб при
// зміні моделі/цінника (lib/ai-economics.md) правити в одному місці.
const INPUT_PRICE_PER_1M_USD = 1;
const OUTPUT_PRICE_PER_1M_USD = 5;

function estimateCostUsd(inputTokens: number, outputTokens: number): number {
  return (inputTokens / 1_000_000) * INPUT_PRICE_PER_1M_USD + (outputTokens / 1_000_000) * OUTPUT_PRICE_PER_1M_USD;
}

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.ok === false) return auth.response;

  const [
    { data: stats, error: statsError },
    { data: recentSignups, error: signupsError },
    { data: aiUsage, error: aiUsageError },
    { data: aiUsageByClient, error: aiUsageByClientError },
    { data: apiLeads, error: apiLeadsError },
  ] = await Promise.all([
    adminSupabaseAdmin.rpc("get_admin_stats"),
    adminSupabaseAdmin.rpc("get_recent_signups", { p_limit: 20 }),
    adminSupabaseAdmin.rpc("get_ai_usage_stats"),
    adminSupabaseAdmin.rpc("get_ai_usage_by_client", { p_limit: 50 }),
    // Раніше заявки на Enterprise/API з /pricing просто тихо лягали в базу
    // без жодного сповіщення чи місця в адмінці, де їх побачити (знайдено
    // користувачем 2026-09-19). Звичайна таблиця, не потрібен RPC.
    adminSupabaseAdmin.from("api_leads").select("*").order("created_at", { ascending: false }).limit(30),
  ]);

  if (statsError || signupsError || aiUsageError || aiUsageByClientError || apiLeadsError) {
    return NextResponse.json(
      { error: (statsError ?? signupsError ?? aiUsageError ?? aiUsageByClientError ?? apiLeadsError)?.message },
      { status: 500 }
    );
  }

  const usage = aiUsage?.[0] ?? null;
  const aiUsageSummary = usage
    ? {
        ...usage,
        estimated_cost_today_usd: estimateCostUsd(usage.input_tokens_today, usage.output_tokens_today),
        estimated_cost_total_usd: estimateCostUsd(usage.input_tokens_total, usage.output_tokens_total),
      }
    : null;

  const clients = (aiUsageByClient ?? []).map((c: any) => ({
    ...c,
    estimated_cost_usd: estimateCostUsd(c.input_tokens, c.output_tokens),
  }));

  return NextResponse.json({
    stats: stats?.[0] ?? null,
    recentSignups: recentSignups ?? [],
    aiUsage: aiUsageSummary,
    aiUsageByClient: clients,
    apiLeads: apiLeads ?? [],
  });
}
