/**
 * app/api/team/invite/route.ts
 *
 * Власник команди запрошує колегу по email — створює team_invites з
 * токеном і одразу надсилає лист із посиланням /team/join?token=...
 * (той самий Resend-акаунт, що й для school-outreach; поки без
 * верифікованого домену onboarding@resend.dev дійде лише на пошту
 * власника акаунту Resend — те саме обмеження, що й в інших листах).
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { seatLimitForPlan } from "@/lib/teamLimits";
import { isAdminEmail } from "@/lib/admin";

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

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

const RESEND_API_KEY = process.env.RESEND_API_KEY!;
const FROM_EMAIL = process.env.OUTREACH_FROM_EMAIL ?? "onboarding@resend.dev";
const SITE_URL = process.env.SITE_URL ?? "https://www.tender-intel.com";

async function sendEmail(to: string, subject: string, html: string) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM_EMAIL, to, subject, html }),
  });
  if (!res.ok) throw new Error((await res.text()) || `Resend помилка ${res.status}`);
}

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return NextResponse.json({ error: "Необхідна авторизація" }, { status: 401 });
  const { data: userData } = await supabaseAdmin.auth.getUser(authHeader.slice("Bearer ".length));
  const user = userData?.user;
  if (!user) return NextResponse.json({ error: "Недійсна сесія" }, { status: 401 });

  const { email } = await req.json();
  if (!email || !email.includes("@")) return NextResponse.json({ error: "Вкажи коректний email" }, { status: 400 });

  const { data: team } = await supabaseAdmin.from("teams").select("id, name").eq("owner_id", user.id).maybeSingle();
  if (!team) return NextResponse.json({ error: "Ти не власник жодної команди" }, { status: 403 });

  // Фаза 3 дашборду 2.0 (2026-09-24): раніше Enterprise "команда без
  // обмежень" не мала жодної реальної стелі в коді — рахуємо місце і серед
  // учасників, і серед уже надісланих запрошень (щоб не можна було обійти
  // ліміт черговими pending-запрошеннями понад стелю).
  const plan = await getActivePlan(user.id, user.email);
  const seatLimit = seatLimitForPlan(plan);
  const [{ count: memberCount }, { count: pendingCount }] = await Promise.all([
    supabaseAdmin.from("team_members").select("id", { count: "exact", head: true }).eq("team_id", team.id),
    supabaseAdmin.from("team_invites").select("id", { count: "exact", head: true }).eq("team_id", team.id).eq("status", "pending"),
  ]);
  const seatsUsed = (memberCount ?? 0) + (pendingCount ?? 0);
  if (seatsUsed >= seatLimit) {
    return NextResponse.json(
      {
        error:
          plan === "enterprise"
            ? `Досягнуто ліміту команди (${seatLimit} місць). Напиши нам, якщо команді потрібно більше.`
            : `Досягнуто ліміту тарифу (${seatLimit} місць). Перейди на Enterprise для більшої команди.`,
      },
      { status: 403 }
    );
  }

  const { data: invite, error } = await supabaseAdmin
    .from("team_invites")
    .insert({ team_id: team.id, email: email.toLowerCase().trim(), invited_by: user.id })
    .select("token")
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const joinUrl = `${SITE_URL}/team/join?token=${invite.token}`;
  try {
    await sendEmail(
      email,
      `Запрошення до команди "${team.name}" на TenderIntel`,
      `<p>Тебе запросили до команди «${team.name}» на TenderIntel — спільний конвеєр тендерів для команди.</p>
      <p><a href="${joinUrl}">Приєднатись →</a></p>
      <p>Якщо в тебе ще нема акаунту — спершу зареєструйся тим самим email (${email}), потім перейди за посиланням.</p>`
    );
  } catch (err: any) {
    // Запис уже створено — лист міг не дійти (напр. обмеження Resend-домену),
    // але власник команди все одно бачить запрошення в списку "очікують"
    // і може скинути посилання вручну.
    console.warn("team/invite: лист не надіслано:", err.message);
    return NextResponse.json({ success: true, emailSent: false, joinUrl });
  }

  return NextResponse.json({ success: true, emailSent: true });
}
