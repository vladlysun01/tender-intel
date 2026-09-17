/**
 * app/api/team/accept/route.ts
 *
 * Прийняття запрошення по токену — користувач має бути залогінений
 * (тим самим email, на який слали запрошення, інакше легко приєднатись
 * до чужої команди, підглянувши токен з чужого листа).
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return NextResponse.json({ error: "Необхідна авторизація" }, { status: 401 });
  const { data: userData } = await supabaseAdmin.auth.getUser(authHeader.slice("Bearer ".length));
  const user = userData?.user;
  if (!user) return NextResponse.json({ error: "Недійсна сесія" }, { status: 401 });

  const { token } = await req.json();
  if (!token) return NextResponse.json({ error: "Відсутній токен" }, { status: 400 });

  const { data: invite } = await supabaseAdmin
    .from("team_invites")
    .select("id, team_id, email, status")
    .eq("token", token)
    .maybeSingle();

  if (!invite) return NextResponse.json({ error: "Запрошення не знайдено" }, { status: 404 });
  if (invite.status !== "pending") return NextResponse.json({ error: "Запрошення вже використано або відкликано" }, { status: 400 });
  if (invite.email.toLowerCase() !== user.email?.toLowerCase()) {
    return NextResponse.json({ error: `Це запрошення для ${invite.email}, а ти залогінений як ${user.email}` }, { status: 403 });
  }

  const { data: existing } = await supabaseAdmin.from("team_members").select("id").eq("user_id", user.id).maybeSingle();
  if (existing) return NextResponse.json({ error: "Ти вже в іншій команді — спершу вийди з неї" }, { status: 400 });

  const { error: memberError } = await supabaseAdmin
    .from("team_members")
    .insert({ team_id: invite.team_id, user_id: user.id, role: "member" });
  if (memberError) return NextResponse.json({ error: memberError.message }, { status: 500 });

  await supabaseAdmin
    .from("team_invites")
    .update({ status: "accepted", accepted_at: new Date().toISOString() })
    .eq("id", invite.id);

  return NextResponse.json({ success: true });
}
