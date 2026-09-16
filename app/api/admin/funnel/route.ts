/**
 * app/api/admin/funnel/route.ts
 *
 * Агрегація funnel_events для /admin/funnel — унікальні користувачі на
 * кожному кроці, за останні N днів.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, adminSupabaseAdmin } from "@/lib/admin";

const STEPS = [
  "dashboard_view",
  "generate_draft_click",
  "generate_draft_success",
  "generate_draft_error",
  "analyze_documents_click",
  "analyze_documents_success",
  "analyze_documents_error",
];

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.ok === false) return auth.response;

  const days = parseInt(req.nextUrl.searchParams.get("days") ?? "14", 10);
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  const { data: events, error } = await adminSupabaseAdmin
    .from("funnel_events")
    .select("event, user_id, meta, created_at")
    .gte("created_at", since)
    .order("created_at", { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const uniqueByStep: Record<string, Set<string>> = {};
  for (const step of STEPS) uniqueByStep[step] = new Set();
  const anonymousCounts: Record<string, number> = {};

  for (const e of events ?? []) {
    if (!STEPS.includes(e.event)) continue;
    if (e.user_id) uniqueByStep[e.event].add(e.user_id);
    else anonymousCounts[e.event] = (anonymousCounts[e.event] ?? 0) + 1;
  }

  const steps = STEPS.map((step) => ({
    event: step,
    uniqueUsers: uniqueByStep[step].size,
    anonymousEvents: anonymousCounts[step] ?? 0,
  }));

  const recentErrors = (events ?? [])
    .filter((e) => e.event.endsWith("_error"))
    .slice(0, 20)
    .map((e) => ({ event: e.event, createdAt: e.created_at, message: (e.meta as any)?.message ?? null }));

  return NextResponse.json({ days, steps, recentErrors, totalEvents: events?.length ?? 0 });
}
