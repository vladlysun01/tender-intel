/**
 * app/api/admin/stats/route.ts
 *
 * Агрегована статистика для /admin — тільки для email зі списку ADMIN_EMAILS.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, adminSupabaseAdmin } from "@/lib/admin";

// Claude Haiku 4.5 (lib/anthropic.ts) $1/$5, Gemini Flash (lib/gemini.ts)
// $0.30/$2.50 за 1М вх./вих. токенів — з 2026-09-20 free-тариф на Gemini,
// Pro/Enterprise на Claude (lib/ai-router.ts), тож рахуємо кожен провайдер
// за своєю ціною, а не однією для обох (інакше Gemini-витрати завищились
// би втричі). Тут, а не в SQL, щоб при зміні цінника правити в одному місці.
const PRICE_PER_1M_USD = {
  claude: { input: 1, output: 5 },
  gemini: { input: 0.3, output: 2.5 },
} as const;

function estimateCostUsd(provider: keyof typeof PRICE_PER_1M_USD, inputTokens: number, outputTokens: number): number {
  const price = PRICE_PER_1M_USD[provider];
  return (inputTokens / 1_000_000) * price.input + (outputTokens / 1_000_000) * price.output;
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
        estimated_cost_today_usd:
          estimateCostUsd("claude", usage.claude_input_tokens_today, usage.claude_output_tokens_today) +
          estimateCostUsd("gemini", usage.gemini_input_tokens_today, usage.gemini_output_tokens_today),
        estimated_cost_total_usd:
          estimateCostUsd("claude", usage.claude_input_tokens_total, usage.claude_output_tokens_total) +
          estimateCostUsd("gemini", usage.gemini_input_tokens_total, usage.gemini_output_tokens_total),
      }
    : null;

  const clients = (aiUsageByClient ?? []).map((c: any) => ({
    ...c,
    estimated_cost_usd:
      estimateCostUsd("claude", c.claude_input_tokens, c.claude_output_tokens) +
      estimateCostUsd("gemini", c.gemini_input_tokens, c.gemini_output_tokens),
  }));

  return NextResponse.json({
    stats: stats?.[0] ?? null,
    recentSignups: recentSignups ?? [],
    aiUsage: aiUsageSummary,
    aiUsageByClient: clients,
    apiLeads: apiLeads ?? [],
  });
}
