/**
 * app/api/webhooks/wayforpay/route.ts
 *
 * WayForPay стукається сюди (serviceUrl з /api/checkout/create) після
 * кожної спроби списання — і першої, і кожного наступного регулярного
 * платежу за regularMode. ПУБЛІЧНИЙ роут, без сесії користувача — тому
 * підпис перевіряємо обовʼязково, інакше будь-хто міг би самостійно
 * "підтвердити" собі оплату Pro фейковим запитом.
 *
 * Реальні merchantAccount/secretKey підключено (2026-09-09). Кожна
 * спроба списання (перша й кожна регулярна) додатково пишеться в
 * payment_events — окремий журнал для звітності, бо subscriptions
 * зберігає лише ПОТОЧНИЙ статус, а не історію.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { verifyCallbackSignature, buildAckResponse, type CallbackPayload } from "@/lib/wayforpay";

const supabaseAdmin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

function addOneMonth(): string {
  const d = new Date();
  d.setMonth(d.getMonth() + 1);
  return d.toISOString();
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
    .select("id, user_id, status")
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
