/**
 * lib/admin.ts
 *
 * Дуже проста перевірка "чи це адмін" — поки нема повноцінної ролей-моделі
 * (rbac), звіряємо email користувача зі списком у ADMIN_EMAILS (через кому)
 * в env. Токен передається так само, як у generate-draft — Authorization
 * заголовок з access_token сесії, перевірений через service role.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export type AdminAuthResult = { ok: true; email: string } | { ok: false; response: NextResponse };

export async function requireAdmin(req: NextRequest): Promise<AdminAuthResult> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return { ok: false, response: NextResponse.json({ error: "Не авторизовано" }, { status: 401 }) };
  }

  const token = authHeader.slice("Bearer ".length);
  const { data: userData } = await supabaseAdmin.auth.getUser(token);
  const email = userData?.user?.email?.toLowerCase();

  if (!email || !adminEmails().includes(email)) {
    return { ok: false, response: NextResponse.json({ error: "Немає доступу" }, { status: 403 }) };
  }

  return { ok: true, email };
}

export { supabaseAdmin as adminSupabaseAdmin };
