/**
 * app/api/admin/schools/route.ts
 *
 * Список шкіл (buyers.buyer_type = 'школа') для холодного аутріча з
 * /admin/schools — з email, регіоном, і позначкою чи вже надсилали лист
 * (school_outreach_log), щоб не спамити одну й ту саму школу двічі
 * випадково. Тільки для адмінів (lib/admin.ts).
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, adminSupabaseAdmin } from "@/lib/admin";

const PAGE_SIZE = 50;

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.ok === false) return auth.response;

  const { searchParams } = req.nextUrl;
  const region = searchParams.get("region");
  const search = searchParams.get("search");
  const onlyNotSent = searchParams.get("onlyNotSent") === "true";
  const page = parseInt(searchParams.get("page") ?? "0", 10);

  let query = adminSupabaseAdmin
    .from("buyers")
    .select("id, name, region, locality, street_address, contact_name, contact_email, contact_phone", {
      count: "exact",
    })
    .eq("buyer_type", "школа")
    .not("contact_email", "is", null);

  if (region) query = query.eq("region", region);
  if (search) query = query.ilike("name", `%${search}%`);

  query = query.order("name").range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);

  const { data: schools, count, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Позначаємо, кому вже надсилали (з усього журналу, а не лише поточної
  // сторінки — інакше при переході по сторінках позначка "вже надіслано"
  // губилась би).
  const ids = (schools ?? []).map((s) => s.id);
  let sentSet = new Set<string>();
  if (ids.length > 0) {
    const { data: sent } = await adminSupabaseAdmin
      .from("school_outreach_log")
      .select("buyer_id")
      .in("buyer_id", ids)
      .eq("status", "sent");
    sentSet = new Set((sent ?? []).map((s) => s.buyer_id));
  }

  let result = (schools ?? []).map((s) => ({ ...s, alreadySent: sentSet.has(s.id) }));
  if (onlyNotSent) result = result.filter((s) => !s.alreadySent);

  // Список регіонів для фільтра — окремим легким запитом (розподіл, не сирі рядки).
  const { data: regionsRaw } = await adminSupabaseAdmin
    .from("buyers")
    .select("region")
    .eq("buyer_type", "школа")
    .not("region", "is", null)
    .not("contact_email", "is", null);
  const regions = Array.from(new Set((regionsRaw ?? []).map((r) => r.region))).sort();

  return NextResponse.json({
    schools: result,
    total: count ?? 0,
    page,
    pageSize: PAGE_SIZE,
    regions,
  });
}
