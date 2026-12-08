import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const PAGE_SIZE = 50;
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const digest = (text: string) => createHash("sha256").update(text).digest();
const badRequest = () => NextResponse.json({ error: "Invalid request" }, { status: 400 });

async function list(db: SupabaseClient, input: Record<string, unknown>) {
  const { region, search, onlyNotSent, page } = input;
  if (typeof page !== "number" || !Number.isInteger(page) || page < 0 || page > 10000 ||
      (region != null && (typeof region !== "string" || region.length > 100)) ||
      (search != null && (typeof search !== "string" || search.length > 100))) return badRequest();
  let query = db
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
  if (error) return NextResponse.json({ error: "School records unavailable" }, { status: 500 });

  const ids = (schools ?? []).map((s) => s.id);
  let sentSet = new Set<string>();
  if (ids.length > 0) {
    const { data: sent } = await db
      .from("school_outreach_log")
      .select("buyer_id")
      .in("buyer_id", ids)
      .eq("status", "sent");
    sentSet = new Set((sent ?? []).map((s) => s.buyer_id));
  }

  let result = (schools ?? []).map((s) => ({ ...s, alreadySent: sentSet.has(s.id) }));
  if (onlyNotSent) result = result.filter((s) => !s.alreadySent);

  const { data: regionsRaw } = await db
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

async function recipients(db: SupabaseClient, ids: string[]) {
  if (!ids.length) return [];
  const { data, error } = await db.from("buyers")
    .select("id, name, contact_name, contact_email")
    .eq("buyer_type", "школа").in("id", ids);
  if (error) throw new Error("School records unavailable");
  return data ?? [];
}

export async function POST(request: Request) {
  const secret = process.env.SCHOOL_OUTREACH_BRIDGE_SECRET;
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || secret.length < 32 || !url || !serviceKey) {
    return NextResponse.json({ error: "Integration unavailable" }, { status: 503 });
  }
  const credential = request.headers.get("authorization");
  if (!credential || !timingSafeEqual(digest(credential), digest(`Bearer ${secret}`))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let input: Record<string, unknown>;
  try {
    input = await request.json();
  } catch {
    return badRequest();
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) return badRequest();
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });
  try {
    if (input.operation === "list") return await list(db, input);
    if (input.operation === "recipients") {
      const ids = input.buyerIds;
      if (!Array.isArray(ids) || ids.length > 250 ||
          ids.some((id) => typeof id !== "string" || !ID.test(id))) return badRequest();
      return NextResponse.json({ schools: await recipients(db, ids) });
    }
    if (input.operation === "record") {
      const items = input.items;
      if (!Array.isArray(items) || items.length > 250 ||
          items.some((item) => !item || typeof item.buyerId !== "string" ||
            !ID.test(item.buyerId) || !["sent", "failed"].includes(item.status))) return badRequest();
      const schools = await recipients(db, items.map((item) => item.buyerId));
      const emailById = new Map(schools.map((school) => [school.id, school.contact_email]));
      const rows = items.flatMap((item) => {
        const email = emailById.get(item.buyerId);
        return email ? [{ buyer_id: item.buyerId, email, status: item.status }] : [];
      });
      if (rows.length) {
        const { error } = await db.from("school_outreach_log").insert(rows);
        if (error) throw new Error("Outreach log unavailable");
      }
      return NextResponse.json({ ok: true });
    }
    return badRequest();
  } catch {
    return NextResponse.json({ error: "School outreach unavailable" }, { status: 502 });
  }
}
