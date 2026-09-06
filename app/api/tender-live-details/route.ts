/**
 * app/api/tender-live-details/route.ts
 *
 * Тонкий сервер-side проксі до fetchTenderDetails(). Потрібен тому, що
 * dashboard розгортає картку тендеру в браузері (документи, стадії/періоди),
 * а ці дані більше НЕ зберігаються в базі (див. supabase/migrations —
 * прибрали raw_data) і Prozorro API не віддає CORS-заголовки для прямих
 * запитів з браузера — тому запит іде через наш бекенд.
 */

import { NextRequest, NextResponse } from "next/server";
import { fetchTenderDetails } from "@/lib/prozorro";

export async function GET(req: NextRequest) {
  const tenderId = req.nextUrl.searchParams.get("tenderId");
  if (!tenderId) {
    return NextResponse.json({ error: "Відсутній tenderId" }, { status: 400 });
  }

  const raw = await fetchTenderDetails(tenderId);
  if (!raw) {
    return NextResponse.json({ error: "Тендер не знайдено у Prozorro" }, { status: 404 });
  }

  return NextResponse.json({
    documents: raw.documents ?? [],
    tenderID: raw.tenderID ?? null,
    procurementMethodType: raw.procurementMethodType ?? null,
    status: raw.status ?? null,
    enquiryPeriod: raw.enquiryPeriod ?? null,
    tenderPeriod: raw.tenderPeriod ?? null,
    auctionPeriod: raw.auctionPeriod ?? raw.auctionPeriods?.[0] ?? null,
    qualificationPeriod: raw.qualificationPeriod ?? null,
    awardPeriod: raw.awardPeriod ?? null,
  });
}
