/**
 * app/api/admin/stats/route.ts
 *
 * Агрегована статистика для /admin — тільки для email зі списку ADMIN_EMAILS.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, adminSupabaseAdmin } from "@/lib/admin";

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.ok === false) return auth.response;

  const [{ data: stats, error: statsError }, { data: recentSignups, error: signupsError }] = await Promise.all([
    adminSupabaseAdmin.rpc("get_admin_stats"),
    adminSupabaseAdmin.rpc("get_recent_signups", { p_limit: 20 }),
  ]);

  if (statsError || signupsError) {
    return NextResponse.json({ error: (statsError ?? signupsError)?.message }, { status: 500 });
  }

  return NextResponse.json({ stats: stats?.[0] ?? null, recentSignups: recentSignups ?? [] });
}
