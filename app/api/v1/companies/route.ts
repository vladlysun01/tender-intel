/**
 * app/api/v1/companies/route.ts
 *
 * ROADMAP-05: публічний API-ендпоінт, той самий принцип, що й /api/v1/tenders.
 *
 * GET /api/v1/companies?name=...&edrpou=...&region=...&limit=&offset=
 */

import { NextRequest, NextResponse } from "next/server";
import { authenticateApiKey, apiSupabaseAdmin } from "@/lib/apiAuth";

export async function GET(req: NextRequest) {
  const auth = await authenticateApiKey(req);
  if (auth.ok === false) return auth.response;

  const sp = req.nextUrl.searchParams;
  const limit = Math.min(parseInt(sp.get("limit") ?? "50", 10) || 50, 200);
  const offset = Math.max(parseInt(sp.get("offset") ?? "0", 10) || 0, 0);

  let query = apiSupabaseAdmin
    .from("companies")
    .select("id, name, edrpou, region, total_bids, total_wins, first_seen_at, last_seen_at", { count: "exact" })
    .order("total_wins", { ascending: false })
    .range(offset, offset + limit - 1);

  if (sp.get("edrpou")) query = query.eq("edrpou", sp.get("edrpou")!);
  if (sp.get("region")) query = query.eq("region", sp.get("region")!);
  if (sp.get("name")) query = query.ilike("name", `%${sp.get("name")}%`);

  const { data, error, count } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({
    data,
    pagination: { limit, offset, total: count },
    tier: auth.apiKey.tier,
  });
}
