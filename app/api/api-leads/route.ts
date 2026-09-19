/**
 * app/api/api-leads/route.ts
 *
 * Заявки на Enterprise API з лендінгу — публічна форма, неавтентифікована.
 * Ключ видається вручну через SQL Editor ПІСЛЯ контакту (self-service
 * заплановано пізніше, ROADMAP-05), тому тут просто фіксуємо лід.
 *
 * Раніше лід просто тихо лягав у api_leads — ніде не було видно, що хтось
 * лишив заявку (ні листа, ні місця в адмінці), знайдено користувачем
 * 2026-09-19 після тестової відправки. Тепер: (1) email адміну одразу
 * (той самий Resend, що й notify-signup/webhooks-wayforpay), best-effort —
 * якщо лист не пішов, лід все одно збережений і видно в /admin;
 * (2) секція в /admin (api/admin/stats — apiLeads).
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS ?? "")
  .split(",")
  .map((e) => e.trim())
  .filter(Boolean);

async function notifyAdmin(lead: {
  companyName: string;
  contactName: string;
  email: string;
  expectedVolume?: string;
  comment?: string;
  leadType: string;
}) {
  if (!RESEND_API_KEY || ADMIN_EMAILS.length === 0) return;
  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.ALERT_FROM_EMAIL ?? "onboarding@resend.dev",
        to: ADMIN_EMAILS,
        subject: `TenderIntel: нова заявка ${lead.leadType === "enterprise" ? "Enterprise" : "API"} — ${lead.companyName}`,
        html: `
          <p>Нова заявка (${lead.leadType}):</p>
          <ul>
            <li><b>Компанія:</b> ${lead.companyName}</li>
            <li><b>Контактна особа:</b> ${lead.contactName}</li>
            <li><b>Email:</b> ${lead.email}</li>
            ${lead.expectedVolume ? `<li><b>Очікуваний обсяг:</b> ${lead.expectedVolume}</li>` : ""}
            ${lead.comment ? `<li><b>Коментар:</b> ${lead.comment}</li>` : ""}
          </ul>
        `,
      }),
    });
  } catch (err) {
    console.error("api-leads: не вдалось надіслати сповіщення адміну:", err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { companyName, contactName, email, expectedVolume, comment, leadType } = await req.json();
    if (!companyName || !contactName || !email) {
      return NextResponse.json({ error: "Заповни назву компанії, контактну особу й email" }, { status: 400 });
    }

    const normalizedLeadType = leadType === "enterprise" ? "enterprise" : "api";

    const { error } = await supabaseAdmin.from("api_leads").insert({
      company_name: companyName,
      contact_name: contactName,
      email,
      expected_volume: expectedVolume || null,
      comment: comment || null,
      lead_type: normalizedLeadType,
    });

    if (error) {
      console.error("api-leads: помилка запису:", error);
      return NextResponse.json({ error: "Внутрішня помилка, спробуй ще раз" }, { status: 500 });
    }

    // AWAIT навмисно (не fire-and-forget): у serverless-функції Vercel
    // виконання може обірватись одразу після відповіді, і лист на
    // resend.com просто не встигне піти. Помилка листа не валить
    // відповідь користувачу (try/catch всередині notifyAdmin) — лід уже
    // збережений незалежно від того, чи дійшло сповіщення.
    await notifyAdmin({ companyName, contactName, email, expectedVolume, comment, leadType: normalizedLeadType });

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Некоректний запит" }, { status: 400 });
  }
}
