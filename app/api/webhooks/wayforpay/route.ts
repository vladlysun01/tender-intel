/**
 * app/api/webhooks/wayforpay/route.ts
 *
 * WayForPay стукається сюди (serviceUrl з /api/checkout/create) після
 * кожної спроби списання — і першої, і кожного наступного регулярного
 * платежу за regularMode. ПУБЛІЧНИЙ роут, без сесії користувача — тому
 * підпис перевіряємо обовʼязково, інакше будь-хто міг би самостійно
 * "підтвердити" собі оплату Pro/Enterprise фейковим запитом.
 *
 * Реальні merchantAccount/secretKey підключено (2026-09-09). Кожна
 * спроба списання (перша й кожна регулярна) додатково пишеться в
 * payment_events — окремий журнал для звітності, бо subscriptions
 * зберігає лише ПОТОЧНИЙ статус, а не історію.
 *
 * 2026-09-19: для plan="enterprise" перший підтверджений платіж
 * автоматично видає API-ключ (issueEnterpriseApiKey) — раніше ключі
 * видавались вручну через SQL Editor після ручного контакту (ROADMAP-05).
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import crypto from "crypto";
import { verifyCallbackSignature, buildAckResponse, type CallbackPayload } from "@/lib/wayforpay";
import { maybeRewardReferral } from "@/lib/referrals";
import { recordAffiliateCommission } from "@/lib/affiliates";

const supabaseAdmin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const FROM_EMAIL = process.env.OUTREACH_FROM_EMAIL ?? "onboarding@resend.dev";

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

/**
 * Видає ключ лише РАЗ на юзера (ідемпотентно) — WayForPay шле "Approved"
 * на КОЖЕН регулярний платіж (той самий orderReference щомісяця), тож
 * без перевірки "чи вже є активний ключ" створювався б новий ключ щомісяця.
 * Ключ — 32 байти crypto-випадковості в hex (64 символи), з префіксом
 * "ti_live_" для впізнаваності в логах/підтримці (той самий підхід, що
 * й у Stripe/подібних — префікс не секретний, просто маркер формату).
 */
async function issueEnterpriseApiKeyIfNeeded(userId: string, email: string | null) {
  const { data: existing } = await supabaseAdmin
    .from("api_keys")
    .select("id")
    .eq("user_id", userId)
    .eq("tier", "enterprise")
    .eq("is_active", true)
    .maybeSingle();
  if (existing) return; // вже видано раніше — нічого не робимо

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
    console.error("wayforpay webhook: не вдалось створити Enterprise API-ключ:", error);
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
      // Ключ уже в базі й видно в /account — лист не критичний.
      console.warn("wayforpay webhook: лист з API-ключем не надіслано:", err.message);
    }
  }
}

export async function POST(req: NextRequest) {
  let payload: CallbackPayload;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ error: "Невалідний JSON" }, { status: 400 });
  }

  if (!verifyCallbackSignature(payload)) {
    console.error("wayforpay webhook: підпис не збігається, ігнорую", payload.orderReference);
    return NextResponse.json({ error: "Невалідний підпис" }, { status: 400 });
  }

  const { data: sub } = await supabaseAdmin
    .from("subscriptions")
    .select("id, user_id, status, plan")
    .eq("wayforpay_order_ref", payload.orderReference)
    .maybeSingle();

  if (!sub) {
    console.error("wayforpay webhook: підписку не знайдено за orderReference", payload.orderReference);
    // Все одно підтверджуємо отримання — інакше WayForPay продовжить ретраїти
    // запит, а знайти цю підписку він від того не почне.
    return NextResponse.json(buildAckResponse(payload.orderReference));
  }

  // Журнал КОЖНОЇ спроби списання — і першої, і кожного наступного
  // регулярного платежу (WayForPay шле однаковий orderReference на всі
  // з них). Раніше цей вебхук лише оновлював subscriptions.status, тому
  // не було способу дізнатись, скільки й коли реально надійшло за
  // конкретний період — критично для бухгалтерії/звітності ФОП.
  const { error: logError } = await supabaseAdmin.from("payment_events").insert({
    user_id: sub.user_id,
    order_reference: payload.orderReference,
    amount: payload.amount,
    currency: payload.currency,
    transaction_status: payload.transactionStatus,
    reason_code: payload.reasonCode,
    reason: (payload as any).reason ?? null,
    raw_payload: payload,
  });
  if (logError) {
    // Не провалюємо весь вебхук через збій логування — підписку все
    // одно треба оновити, інакше WayForPay ретраїтиме запит.
    console.error("wayforpay webhook: не вдалось залогувати payment_events:", logError);
  }

  if (payload.transactionStatus === "Approved") {
    await supabaseAdmin
      .from("subscriptions")
      .update({ status: "active", current_period_end: addOneMonth(), updated_at: new Date().toISOString() })
      .eq("id", sub.id);

    if (sub.plan === "enterprise") {
      const { data: userData } = await supabaseAdmin.auth.admin.getUserById(sub.user_id);
      await issueEnterpriseApiKeyIfNeeded(sub.user_id, userData?.user?.email ?? null);
    }

    // Реферальна нагорода — лише на ПЕРШУ успішну оплату (перевірка
    // всередині maybeRewardReferral), не на кожен регулярний платіж.
    try {
      await maybeRewardReferral(supabaseAdmin, sub.user_id);
    } catch (err) {
      // Нагорода не критична для самого факту оплати — не провалюємо вебхук.
      console.error("wayforpay webhook: реферальна нагорода не видана:", err);
    }

    // Грошова партнерська програма — на КОЖЕН успішний платіж, поки
    // клієнт платить (recurring), на відміну від одноразового referral.
    try {
      await recordAffiliateCommission(supabaseAdmin, sub.user_id, payload.orderReference, payload.amount ?? 0, sub.plan);
    } catch (err) {
      console.error("wayforpay webhook: комісія партнеру не нарахована:", err);
    }
  } else if (["Declined", "Expired", "RefundInProcessing", "Refunded"].includes(payload.transactionStatus)) {
    await supabaseAdmin
      .from("subscriptions")
      .update({ status: "past_due", updated_at: new Date().toISOString() })
      .eq("id", sub.id);
  }
  // Інші статуси (наприклад "InProcessing" — 3DS ще не завершено) свідомо
  // не чіпають запис: WayForPay надішле ще один вебхук, коли статус
  // стане фінальним.

  return NextResponse.json(buildAckResponse(payload.orderReference));
}
