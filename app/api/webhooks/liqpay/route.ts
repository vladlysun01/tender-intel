/**
 * app/api/webhooks/liqpay/route.ts
 *
 * ROADMAP-11 (LiqPay, підготовка наперед 2026-09-26 — реальних ключів ще
 * немає, див. lib/liqpay.ts). Дзеркало app/api/webhooks/wayforpay/route.ts
 * (та сама логіка активації підписки/payment_events/Enterprise-ключа/
 * реферальної нагороди), СВІДОМО не рефакторено в спільну функцію з
 * вебхуком WayForPay — той файл живий і перевірений реальним платежем
 * (2026-09-09), ризикувати регресією заради усунення дублювання коду тут
 * невиправдано.
 *
 * LiqPay шле callback як POST application/x-www-form-urlencoded з двома
 * полями: data (base64 JSON) і signature. ПУБЛІЧНИЙ роут без сесії —
 * підпис перевіряємо обов'язково (verifyAndDecodeLiqPayCallback), інакше
 * будь-хто міг би підробити "success" і активувати собі підписку.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import crypto from "crypto";
import { verifyAndDecodeLiqPayCallback } from "@/lib/liqpay";
import { maybeRewardReferral } from "@/lib/referrals";
import { recordAffiliateCommission } from "@/lib/affiliates";

const supabaseAdmin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const FROM_EMAIL = process.env.OUTREACH_FROM_EMAIL ?? "onboarding@resend.dev";

// Статуси LiqPay, що означають "гроші реально надійшли" — за
// документацією: "success" (разовий платіж) і "subscribed" (перший
// платіж регулярної підписки успішний). Кожен наступний місяць
// регулярного списання LiqPay також шле "success" з тим самим order_id.
const SUCCESS_STATUSES = ["success", "subscribed"];
const FAILURE_STATUSES = ["failure", "error", "reversed", "unsubscribed"];

function addOneMonth(): string {
  const d = new Date();
  d.setMonth(d.getMonth() + 1);
  return d.toISOString();
}

async function sendEmail(to: string, subject: string, html: string) {
  if (!RESEND_API_KEY) return;
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM_EMAIL, to, subject, html }),
  });
  if (!res.ok) throw new Error((await res.text()) || `Resend помилка ${res.status}`);
}

// Той самий підхід ідемпотентності, що й у issueEnterpriseApiKeyIfNeeded
// (wayforpay/route.ts) — окрема копія, не спільний імпорт, з причини,
// поясненої в коментарі вгорі файлу.
async function issueEnterpriseApiKeyIfNeeded(userId: string, email: string | null) {
  const { data: existing } = await supabaseAdmin
    .from("api_keys")
    .select("id")
    .eq("user_id", userId)
    .eq("tier", "enterprise")
    .eq("is_active", true)
    .maybeSingle();
  if (existing) return;

  const { data: profile } = await supabaseAdmin
    .from("user_profiles")
    .select("company_name")
    .eq("id", userId)
    .maybeSingle();
  const clientName = profile?.company_name || email || `enterprise-${userId.slice(0, 8)}`;

  const key = `ti_live_${crypto.randomBytes(32).toString("hex")}`;
  const { error } = await supabaseAdmin.from("api_keys").insert({
    key,
    client_name: clientName,
    tier: "enterprise",
    is_active: true,
    user_id: userId,
  });
  if (error) {
    console.error("liqpay webhook: не вдалось створити Enterprise API-ключ:", error);
    return;
  }

  if (email) {
    try {
      await sendEmail(
        email,
        "Твій Enterprise API-ключ на TenderIntel",
        `<p>Дякуємо за оформлення TenderIntel Enterprise! Ось твій API-ключ для повного доступу до /api/v1/*:</p>
        <p style="font-family:monospace;background:#F3F3F1;padding:12px 16px;border-radius:8px;word-break:break-all;">${key}</p>
        <p>Ключ також завжди доступний у твоєму кабінеті: <a href="https://www.tender-intel.com/account">tender-intel.com/account</a>.</p>
        <p>Передавай його в заголовку <code>X-API-Key</code>. Ліміт — 100 000 запитів/добу.</p>`
      );
    } catch (err: any) {
      console.warn("liqpay webhook: лист з API-ключем не надіслано:", err.message);
    }
  }
}

export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  const data = form?.get("data");
  const signature = form?.get("signature");
  if (typeof data !== "string" || typeof signature !== "string") {
    return NextResponse.json({ error: "Відсутні data/signature" }, { status: 400 });
  }

  const payload = verifyAndDecodeLiqPayCallback(data, signature);
  if (!payload) {
    console.error("liqpay webhook: підпис не збігається чи LiqPay не налаштовано, ігнорую");
    return NextResponse.json({ error: "Невалідний підпис" }, { status: 400 });
  }

  const { data: sub } = await supabaseAdmin
    .from("subscriptions")
    .select("id, user_id, status, plan")
    .eq("liqpay_order_ref", payload.order_id)
    .maybeSingle();

  if (!sub) {
    console.error("liqpay webhook: підписку не знайдено за order_id", payload.order_id);
    // LiqPay не ретраїть так само агресивно, як WayForPay, але все одно
    // відповідаємо 200 — знайти підписку повторний запит все одно не
    // допоможе, а зайвий 4xx/5xx у моніторингу LiqPay не потрібен.
    return NextResponse.json({ ok: true });
  }

  const { error: logError } = await supabaseAdmin.from("payment_events").insert({
    user_id: sub.user_id,
    order_reference: payload.order_id,
    amount: payload.amount ?? 0,
    currency: payload.currency ?? "UAH",
    transaction_status: payload.status,
    reason: payload.err_description ?? null,
    raw_payload: payload,
  });
  if (logError) {
    console.error("liqpay webhook: не вдалось залогувати payment_events:", logError);
  }

  if (SUCCESS_STATUSES.includes(payload.status)) {
    await supabaseAdmin
      .from("subscriptions")
      .update({ status: "active", current_period_end: addOneMonth(), updated_at: new Date().toISOString() })
      .eq("id", sub.id);

    if (sub.plan === "enterprise") {
      const { data: userData } = await supabaseAdmin.auth.admin.getUserById(sub.user_id);
      await issueEnterpriseApiKeyIfNeeded(sub.user_id, userData?.user?.email ?? null);
    }

    try {
      await maybeRewardReferral(supabaseAdmin, sub.user_id);
    } catch (err) {
      console.error("liqpay webhook: реферальна нагорода не видана:", err);
    }

    // Грошова партнерська програма — на ВІДМІНУ від referral-бонусу (лише
    // перша оплата), комісія нараховується на КОЖЕН успішний платіж, поки
    // клієнт платить (recurring).
    try {
      await recordAffiliateCommission(supabaseAdmin, sub.user_id, payload.order_id, payload.amount ?? 0, sub.plan);
    } catch (err) {
      console.error("liqpay webhook: комісія партнеру не нарахована:", err);
    }
  } else if (FAILURE_STATUSES.includes(payload.status)) {
    await supabaseAdmin
      .from("subscriptions")
      .update({ status: "past_due", updated_at: new Date().toISOString() })
      .eq("id", sub.id);
  }
  // Інші статуси (напр. "wait_accept" — 3DS ще не завершено, "processing")
  // свідомо не чіпають запис: LiqPay надішле ще один колбек, коли статус
  // стане фінальним.

  return NextResponse.json({ ok: true });
}
