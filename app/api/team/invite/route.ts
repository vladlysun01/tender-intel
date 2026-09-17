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

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const RESEND_API_KEY = process.env.RESEND_API_KEY!;
const FROM_EMAIL = process.env.OUTREACH_FROM_EMAIL ?? "onboarding@resend.dev";
const SITE_URL = process.env.SITE_URL ?? "https://tender-intel-blue.vercel.app";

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
