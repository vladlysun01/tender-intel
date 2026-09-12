/**
 * app/api/admin/schools/send/route.ts
 *
 * Ручна відправка пропозиції TeacherPlan AI обраній пачці шкіл через Resend.
 * Свідомо БЕЗ автоматичного/масового режиму без огляду — адмін щоразу сам
 * бачить список і сам тисне "Відправити" (рекомендований варіант, обраний
 * користувачем 2026-09-12), щоб не розіслати випадково забагато чи з
 * неперевіреним текстом.
 *
 * {{contact_name}} / {{school_name}} — прості плейсхолдери в темі/тексті,
 * підставляються окремо під кожного отримувача.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, adminSupabaseAdmin } from "@/lib/admin";

const RESEND_API_KEY = process.env.RESEND_API_KEY!;
// Окремий від ALERT_FROM_EMAIL (check-alerts.ts) — це холодний B2B-лист,
// а не сповіщення для тих, хто вже підписався, варто мати змогу
// налаштувати ім'я відправника окремо, якщо знадобиться.
const FROM_EMAIL = process.env.OUTREACH_FROM_EMAIL ?? process.env.ALERT_FROM_EMAIL ?? "onboarding@resend.dev";

function fillTemplate(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? "");
}

async function sendEmail(to: string, subject: string, html: string) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: FROM_EMAIL, to, subject, html }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(body || `Resend помилка ${res.status}`);
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.ok === false) return auth.response;

  const { buyerIds, subject, bodyHtml } = await req.json();
  if (!Array.isArray(buyerIds) || buyerIds.length === 0) {
    return NextResponse.json({ error: "Не обрано жодної школи" }, { status: 400 });
  }
  if (!subject || !bodyHtml) {
    return NextResponse.json({ error: "Тема й текст листа обов'язкові" }, { status: 400 });
  }
  if (buyerIds.length > 250) {
    return NextResponse.json({ error: "За раз можна не більше 250 — розбий на кілька пачок" }, { status: 400 });
  }

  const { data: schools, error } = await adminSupabaseAdmin
    .from("buyers")
    .select("id, name, contact_name, contact_email")
    .in("id", buyerIds);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const results: { buyerId: string; email: string; status: "sent" | "failed"; error?: string }[] = [];

  for (const school of schools ?? []) {
    if (!school.contact_email) {
      results.push({ buyerId: school.id, email: "", status: "failed", error: "Немає email" });
      continue;
    }
    const vars = { contact_name: school.contact_name ?? "Пані/Пане", school_name: school.name };
    try {
      await sendEmail(school.contact_email, fillTemplate(subject, vars), fillTemplate(bodyHtml, vars));
      results.push({ buyerId: school.id, email: school.contact_email, status: "sent" });
    } catch (err: any) {
      results.push({ buyerId: school.id, email: school.contact_email, status: "failed", error: err.message });
    }
    // Не спамити Resend — невеликий проміжок між листами того самого запуску.
    await new Promise((r) => setTimeout(r, 150));
  }

  await adminSupabaseAdmin.from("school_outreach_log").insert(
    results.map((r) => ({
      buyer_id: r.buyerId,
      email: r.email,
      status: r.status,
      error: r.error ?? null,
    }))
  );

  const sentCount = results.filter((r) => r.status === "sent").length;
  return NextResponse.json({ sentCount, failedCount: results.length - sentCount, results });
}
