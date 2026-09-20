/**
 * app/api/admin/articles/route.ts
 *
 * Список чернеток/статей для /admin/articles — лише ADMIN_EMAILS.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, adminSupabaseAdmin } from "@/lib/admin";

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.ok === false) return auth.response;

  const { data, error } = await adminSupabaseAdmin
    .from("articles")
    .select("id, kind, slug, title, excerpt, content, status, generator, generated_at, published_at, reviewed_by")
    .order("generated_at", { ascending: false })
    .limit(100);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ articles: data });
}
