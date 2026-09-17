/**
 * app/api/team/route.ts
 *
 * GET — команда поточного користувача (якщо є) + учасники + запрошення,
 * що очікують. Один запит для завантаження всього стану /team-сторінки.
 * POST — створити нову команду (власник = поточний користувач).
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

async function getUser(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;
  const { data } = await supabaseAdmin.auth.getUser(authHeader.slice("Bearer ".length));
  return data?.user ?? null;
}

export async function GET(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Необхідна авторизація" }, { status: 401 });

  const { data: membership } = await supabaseAdmin
    .from("team_members")
    .select("team_id, role, teams(id, name, owner_id)")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!membership) return NextResponse.json({ team: null });

  const team = membership.teams as any;

  const { data: members } = await supabaseAdmin
    .from("team_members")
    .select("user_id, role, created_at")
    .eq("team_id", team.id);

  // Email-адреси членів — з auth.users (service role, не через звичайний
  // select, бо PostgREST не дає доступу до цієї системної схеми напряму).
  const memberIds = (members ?? []).map((m) => m.user_id);
  const emailById: Record<string, string> = {};
  for (const id of memberIds) {
    const { data } = await supabaseAdmin.auth.admin.getUserById(id);
    if (data?.user?.email) emailById[id] = data.user.email;
  }

  const isOwner = team.owner_id === user.id;
  let pendingInvites: any[] = [];
  if (isOwner) {
    const { data: invites } = await supabaseAdmin
      .from("team_invites")
      .select("id, email, status, created_at")
      .eq("team_id", team.id)
      .eq("status", "pending")
      .order("created_at", { ascending: false });
    pendingInvites = invites ?? [];
  }

  return NextResponse.json({
    team: { id: team.id, name: team.name, isOwner },
    members: (members ?? []).map((m) => ({ userId: m.user_id, role: m.role, email: emailById[m.user_id] ?? null, joinedAt: m.created_at })),
    pendingInvites,
  });
}

export async function POST(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Необхідна авторизація" }, { status: 401 });

  const { name } = await req.json();
  if (!name || typeof name !== "string" || name.trim().length === 0) {
    return NextResponse.json({ error: "Вкажи назву команди" }, { status: 400 });
  }

  // Одна команда на людину поки що — простіше для першої версії UI
  // (перемикач між кількома командами можна додати пізніше без зміни схеми).
  const { data: existing } = await supabaseAdmin.from("team_members").select("id").eq("user_id", user.id).maybeSingle();
  if (existing) return NextResponse.json({ error: "Ти вже в команді" }, { status: 400 });

  const { data: team, error: teamError } = await supabaseAdmin
    .from("teams")
    .insert({ name: name.trim(), owner_id: user.id })
    .select("id, name")
    .single();
  if (teamError) return NextResponse.json({ error: teamError.message }, { status: 500 });

  const { error: memberError } = await supabaseAdmin
    .from("team_members")
    .insert({ team_id: team.id, user_id: user.id, role: "owner" });
  if (memberError) return NextResponse.json({ error: memberError.message }, { status: 500 });

  return NextResponse.json({ team });
}
