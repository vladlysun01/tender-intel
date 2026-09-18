/**
 * app/api/v1/sale-lots/route.ts
 *
 * Публічний API для лотів Prozorro.Продажі — той самий патерн, що
 * /api/v1/tenders. Потребує заголовок X-API-Key.
 *
 * GET /api/v1/sale-lots?selling_method=...&region=...&status=...&min_value=...&limit=&offset=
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
    .from("sale_lots")
    .select(
      "id, auction_id, title, selling_method, status, value_amount, currency, seller_name, seller_edrpou, region, locality, street_address, lat, lng, cadastral_number, area_m2, tender_period_end, auction_start, date_published, date_modified",
      { count: "exact" }
    )
    .order("date_published", { ascending: false, nullsFirst: false })
    .range(offset, offset + limit - 1);

  if (sp.get("selling_method")) query = query.eq("selling_method", sp.get("selling_method")!);
  if (sp.get("status")) query = query.eq("status", sp.get("status")!);
  if (sp.get("region")) query = query.eq("region", sp.get("region")!);
  if (sp.get("min_value")) query = query.gte("value_amount", Number(sp.get("min_value")));
  if (sp.get("max_value")) query = query.lte("value_amount", Number(sp.get("max_value")));
  if (sp.get("geocoded") === "true") query = query.not("lat", "is", null);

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
