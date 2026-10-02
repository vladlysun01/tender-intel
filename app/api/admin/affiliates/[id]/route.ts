/**
 * app/api/admin/affiliates/[id]/route.ts
 *
 * PATCH — або редагування полів партнера (active/commission_pct/notes),
 * або дія action:"mark_paid" — позначає ВСІ його "pending" комісії
 * виплаченими одним кліком (виплати все одно йдуть вручну банківським
 * переказом раз на місяць — тут лише фіксуємо факт після того, як гроші
 * реально пішли).
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/admin";

const supabaseAdmin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin(req);
  if (auth.ok === false) return auth.response;
  const { id } = await params;

  const body = await req.json().catch(() => ({}));

  if (body.action === "mark_paid") {
    const { error } = await supabaseAdmin
      .from("affiliate_commissions")
      .update({ status: "paid", paid_at: new Date().toISOString() })
      .eq("affiliate_id", id)
      .eq("status", "pending");
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ success: true });
  }

  const patch: Record<string, unknown> = {};
  if (typeof body.active === "boolean") patch.active = body.active;
  if (typeof body.commissionPct === "number") patch.commission_pct = body.commissionPct;
  if (body.commissionMonths === null || typeof body.commissionMonths === "number") patch.commission_months = body.commissionMonths;
  if (typeof body.notes === "string") patch.notes = body.notes;

  if (Object.keys(patch).length === 0) return NextResponse.json({ error: "Нема що оновити" }, { status: 400 });

  const { error } = await supabaseAdmin.from("affiliates").update(patch).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}
