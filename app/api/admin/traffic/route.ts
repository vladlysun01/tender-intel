/**
 * app/api/admin/traffic/route.ts
 *
 * ROADMAP-16: агрегація funnel_events для сторінок "pageview"/"cta_click"
 * — той самий підхід, що й /api/admin/funnel (унікальні дії за N днів),
 * але для публічного трафіку (лендінг/pricing/новини), а не дій
 * залогінених користувачів усередині застосунку.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, adminSupabaseAdmin } from "@/lib/admin";

function topN(counts: Record<string, number>, n: number): { key: string; count: number }[] {
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([key, count]) => ({ key, count }));
}

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.ok === false) return auth.response;

  const days = parseInt(req.nextUrl.searchParams.get("days") ?? "14", 10);
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  const { data: events, error } = await adminSupabaseAdmin
    .from("funnel_events")
    .select("event, meta, created_at")
    .in("event", ["pageview", "cta_click"])
    .gte("created_at", since)
    .order("created_at", { ascending: false });

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const pageviews = (events ?? []).filter((e) => e.event === "pageview");
  const clicks = (events ?? []).filter((e) => e.event === "cta_click");

  const byPath: Record<string, number> = {};
  const byReferrer: Record<string, number> = {};
  const byUtmSource: Record<string, number> = {};
  for (const e of pageviews) {
    const meta = (e.meta as any) ?? {};
    const path: string = meta.path ?? "(невідомо)";
    byPath[path] = (byPath[path] ?? 0) + 1;

    // Групуємо реферер за доменом, не повним URL — інакше кожен пошуковий
    // запит Google дає окремий унікальний рядок замість одного "google.com".
    let refKey = "(прямий захід / невідомо)";
    if (meta.referrer) {
      try {
        refKey = new URL(meta.referrer).hostname;
      } catch {
        refKey = String(meta.referrer);
      }
    }
    byReferrer[refKey] = (byReferrer[refKey] ?? 0) + 1;

    if (meta.utm_source) {
      byUtmSource[meta.utm_source] = (byUtmSource[meta.utm_source] ?? 0) + 1;
    }
  }

  const byClickLabel: Record<string, number> = {};
  for (const e of clicks) {
    const label = (e.meta as any)?.label ?? "(без мітки)";
    byClickLabel[label] = (byClickLabel[label] ?? 0) + 1;
  }

  const now = Date.now();
  const last24h = pageviews.filter((e) => now - new Date(e.created_at).getTime() < 24 * 60 * 60 * 1000).length;
  const last7d = pageviews.filter((e) => now - new Date(e.created_at).getTime() < 7 * 24 * 60 * 60 * 1000).length;

  return NextResponse.json({
    days,
    totalPageviews: pageviews.length,
    totalClicks: clicks.length,
    last24h,
    last7d,
    byPath: topN(byPath, 15),
    byReferrer: topN(byReferrer, 15),
    byUtmSource: topN(byUtmSource, 15),
    byClickLabel: topN(byClickLabel, 15),
  });
}
