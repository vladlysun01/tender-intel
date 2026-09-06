/**
 * app/api/v1/tenders/route.ts
 *
 * ROADMAP-05: публічний API-ендпоінт для enterprise-клієнтів, які тягнуть
 * дані у власні системи. Потребує заголовок X-API-Key (див. lib/apiAuth.ts).
 *
 * GET /api/v1/tenders?category=...&region=...&cpv_code=...&status=...&min_value=...&limit=&offset=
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
    .from("tenders")
    .select(
      "id, title, category, cpv_code, estimated_value, currency, status, procurement_method_type, deadline, date_published, date_modified, tender_number, buyers!inner(name, region, edrpou)",
      { count: "exact" }
    )
    .order("date_published", { ascending: false, nullsFirst: false })
    .range(offset, offset + limit - 1);

  if (sp.get("category")) query = query.eq("category", sp.get("category")!);
  if (sp.get("cpv_code")) query = query.eq("cpv_code", sp.get("cpv_code")!);
  if (sp.get("status")) query = query.eq("status", sp.get("status")!);
  if (sp.get("region")) query = query.eq("buyers.region", sp.get("region")!);
  if (sp.get("min_value")) query = query.gte("estimated_value", Number(sp.get("min_value")));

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
