/**
 * app/api/extension/categories/route.ts
 *
 * v3 Chrome-розширення (2026-09-24): на сторінці СПИСКУ тендерів
 * Prozorro CPV-код узагалі не показується текстом (лише назва, замовник,
 * сума, ID тендера) — з'ясовано емпірично зі скріна користувача, тому
 * старий підхід "шукати CPV-текст поруч" на списку не спрацьовує в
 * принципі. Натомість Prozorro показує ID тендера в кожній картці
 * (напр. "UA-2026-09-23-014038-a") — той самий формат, що й tenders.id
 * у нашій базі ("прозорро tender id, беремо як є"). Пакетний лукап за
 * списком ID замість окремого запиту на кожен рядок.
 *
 * GET /api/extension/categories?ids=UA-2026-...,UA-2026-...
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";

const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  realtime: { transport: ws as any },
});

const CORS_HEADERS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET" };
const TENDER_ID_RE = /^UA-\d{4}-\d{2}-\d{2}-\d{6}-[a-zA-Z0-9.]+$/;
// Список тендерів на сторінці Prozorro — реалістично не більше кількох
// десятків карток одразу; жорсткий стелі, а не "скільки попросили".
const MAX_IDS = 60;

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: NextRequest) {
  const idsParam = req.nextUrl.searchParams.get("ids");
  if (!idsParam) {
    return NextResponse.json({ error: "Відсутній ids" }, { status: 400, headers: CORS_HEADERS });
  }

  const ids = Array.from(new Set(idsParam.split(",").map((s) => s.trim()).filter((s) => TENDER_ID_RE.test(s)))).slice(
    0,
    MAX_IDS
  );
  if (ids.length === 0) {
    return NextResponse.json({ items: [] }, { headers: CORS_HEADERS });
  }

  const { data } = await supabase.from("tenders").select("id, cpv_code").in("id", ids);

  return NextResponse.json({ items: data ?? [] }, { headers: CORS_HEADERS });
}
