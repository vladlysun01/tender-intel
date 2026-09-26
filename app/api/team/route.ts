/**
 * app/api/team/route.ts
 *
 * GET — команда поточного користувача (якщо є) + учасники + запрошення,
 * що очікують. Один запит для завантаження всього стану /team-сторінки.
 * POST — створити нову команду (власник = поточний користувач).
 * DELETE — прибрати учасника або скасувати запрошення, що очікує (лише
 * власник). Раніше цього не було взагалі (2026-09-26, знайдено при
 * перегляді /team: "тут якось пусто") — реальна дірка, а не косметика:
 * запрошення, що очікує, УЖЕ займає місце в ліміті команди
 * (seatsUsed = members + pendingInvites), тож одна помилка в email
 * назавжди займала б платне місце без способу це виправити.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { canCreateTeam, seatLimitForPlan } from "@/lib/teamLimits";
import { isAdminEmail } from "@/lib/admin";

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

// Той самий критерій "активний платний доступ", що й /account (isActive
// або в грейс-періоді після скасування) — не дублюємо логіку тарифу
// окремим SQL, просто повторюємо ту саму умову. Адмін — завжди 'enterprise'
// без реальної підписки, щоб не заводити собі платіж заради тестування.
async function getActivePlan(userId: string, email?: string | null): Promise<string | null> {
  if (isAdminEmail(email)) return "enterprise";
  const { data: sub } = await supabaseAdmin
    .from("subscriptions")
    .select("plan, status, current_period_end")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!sub) return null;
  const isActive = sub.status === "active";
  const isCancelledGrace = sub.status === "cancelled" && sub.current_period_end && new Date(sub.current_period_end) > new Date();
  return isActive || isCancelledGrace ? sub.plan : null;
}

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

  // Ліміт місць — за тарифом ВЛАСНИКА команди (не поточного користувача,
  // якщо той не власник), щоб і звичайний учасник бачив реальну стелю.
  const ownerPlan = await getActivePlan(team.owner_id, emailById[team.owner_id]);
  const seatLimit = seatLimitForPlan(ownerPlan);
  const seatsUsed = (members ?? []).length + pendingInvites.length;

  return NextResponse.json({
    team: { id: team.id, name: team.name, isOwner },
    members: (members ?? []).map((m) => ({ userId: m.user_id, role: m.role, email: emailById[m.user_id] ?? null, joinedAt: m.created_at })),
    pendingInvites,
    seatLimit,
    seatsUsed,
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

  // Фаза 3 дашборду 2.0 (2026-09-24): раніше команду міг створити будь-хто
  // на безкоштовному тарифі — реальна прогалина, знайдена користувачем.
  const plan = await getActivePlan(user.id, user.email);
  if (!canCreateTeam(plan)) {
    return NextResponse.json(
      { error: "Команда доступна на тарифах Pro та Enterprise — оформи підписку на /pricing." },
      { status: 403 }
    );
  }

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

export async function DELETE(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Необхідна авторизація" }, { status: 401 });

  const { data: membership } = await supabaseAdmin
    .from("team_members")
    .select("team_id, teams(owner_id)")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!membership) return NextResponse.json({ error: "Немає команди" }, { status: 404 });

  const team = membership.teams as any;
  if (team.owner_id !== user.id) {
    return NextResponse.json({ error: "Лише власник команди може прибирати учасників чи скасовувати запрошення" }, { status: 403 });
  }

  const { type, memberUserId, inviteId } = await req.json();

  if (type === "invite") {
    if (!inviteId) return NextResponse.json({ error: "Не вказано запрошення" }, { status: 400 });
    const { error } = await supabaseAdmin.from("team_invites").delete().eq("id", inviteId).eq("team_id", membership.team_id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (type === "member") {
    if (!memberUserId) return NextResponse.json({ error: "Не вказано учасника" }, { status: 400 });
    if (memberUserId === user.id) return NextResponse.json({ error: "Не можна прибрати самого себе (власника)" }, { status: 400 });
    const { error } = await supabaseAdmin.from("team_members").delete().eq("user_id", memberUserId).eq("team_id", membership.team_id);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Невідома дія" }, { status: 400 });
}
