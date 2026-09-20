/**
 * app/api/admin/articles/[id]/route.ts
 *
 * Апрув/відхилення чернетки статті + редагування перед публікацією —
 * лише ADMIN_EMAILS. action="approve" публікує (status='published',
 * published_at=now()), action="reject" — status='rejected'. Без action,
 * але з title/excerpt/content — просто зберігає правки (не змінюючи
 * статус), щоб можна було поправити текст перед апрувом.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, adminSupabaseAdmin } from "@/lib/admin";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin(req);
  if (auth.ok === false) return auth.response;
  const { id } = await params;

  const body = await req.json();
  const update: Record<string, any> = {};

  if (body.action === "approve") {
    update.status = "published";
    update.published_at = new Date().toISOString();
    update.reviewed_by = auth.email;
  } else if (body.action === "reject") {
    update.status = "rejected";
    update.reviewed_by = auth.email;
  } else {
    if (typeof body.title === "string") update.title = body.title;
    if (typeof body.excerpt === "string") update.excerpt = body.excerpt;
    if (typeof body.content === "string") update.content = body.content;
  }

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: "Нема що оновлювати" }, { status: 400 });
  }

  const { error } = await adminSupabaseAdmin.from("articles").update(update).eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
