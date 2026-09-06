/**
 * app/api/admin/notify-signup/route.ts
 *
 * Викликається вебхуком з бази (notify_admin_new_signup() тригер на
 * auth.users, supabase/migrations/20260906081500_admin_config_table.sql)
 * при кожній новій реєстрації — щоб дізнаватись про нового клієнта одразу
 * поштою, а не заходити щоразу в /admin перевіряти.
 *
 * Захищено спільним секретом (не JWT — це внутрішній виклик від бази, а
 * не від залогіненого користувача), звіряємо з ADMIN_WEBHOOK_SECRET.
 */

import { NextRequest, NextResponse } from "next/server";

export async function POST(req: NextRequest) {
  const secret = req.headers.get("x-admin-webhook-secret");
  if (!secret || secret !== process.env.ADMIN_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Невірний секрет" }, { status: 401 });
  }

  const { email } = await req.json();
  const adminEmails = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);

  if (adminEmails.length === 0 || !process.env.RESEND_API_KEY) {
    return NextResponse.json({ skipped: true });
  }

  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.ALERT_FROM_EMAIL ?? "onboarding@resend.dev",
        to: adminEmails,
        subject: `TenderIntel: нова реєстрація — ${email}`,
        html: `<p>Новий користувач зареєструвався: <b>${email}</b></p>`,
      }),
    });
  } catch (err) {
    console.error("notify-signup: помилка відправки email:", err);
  }

  return NextResponse.json({ ok: true });
}
