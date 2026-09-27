/**
 * app/api/checkout/create-liqpay/route.ts
 *
 * ROADMAP-11 (LiqPay, підготовка наперед — 2026-09-26, реальних ключів
 * ще немає). Дзеркало app/api/checkout/create/route.ts (WayForPay) для
 * реальних тарифів Pro/Enterprise — НЕ підключено до жодної кнопки на
 * /pricing чи /account ще: перш ніж міняти живий шлях оплати, треба
 * спочатку підтвердити інтеграцію тестовим платежем через /admin (той
 * самий порядок, що пройшов WayForPay 2026-09-09). Існує вже зараз,
 * щоб не писати цей роут поспіхом одразу після першого вдалого тесту.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { buildLiqPayCheckout, isLiqPayConfigured } from "@/lib/liqpay";

const supabaseAdmin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

const PLAN_PRICES: Record<string, { amount: number; label: string }> = {
  pro: { amount: 899, label: "TenderIntel Pro — місячна підписка" },
  enterprise: { amount: 3900, label: "TenderIntel Enterprise — місячна підписка" },
};

const SITE_URL = process.env.SITE_URL ?? "https://www.tender-intel.com";

export async function POST(req: NextRequest) {
  if (!isLiqPayConfigured()) {
    return NextResponse.json({ error: "LiqPay ще не підключено — очікуємо public_key/private_key." }, { status: 503 });
  }

  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return NextResponse.json({ error: "Потрібно увійти в акаунт" }, { status: 401 });
  }
  const token = authHeader.slice("Bearer ".length);
  const { data: userData, error: authError } = await supabaseAdmin.auth.getUser(token);
  if (authError || !userData?.user) {
    return NextResponse.json({ error: "Недійсна сесія" }, { status: 401 });
  }
  const user = userData.user;

  const body = await req.json().catch(() => ({}));
  const plan = body.plan === "enterprise" ? "enterprise" : "pro";
  const priceInfo = PLAN_PRICES[plan];

  const orderId = `liqpay-${plan}-${user.id}-${Date.now()}`;

  const { error: dbError } = await supabaseAdmin.from("subscriptions").insert({
    user_id: user.id,
    plan,
    status: "inactive", // стане "active" тільки після підтвердженого вебхука
    provider: "liqpay",
    liqpay_order_ref: orderId,
  });
  if (dbError) {
    console.error("checkout/create-liqpay: не вдалось створити запис підписки:", dbError);
    return NextResponse.json({ error: "Внутрішня помилка, спробуй ще раз" }, { status: 500 });
  }

  const checkout = buildLiqPayCheckout({
    orderId,
    amount: priceInfo.amount,
    currency: "UAH",
    description: priceInfo.label,
    resultUrl: `${SITE_URL}/account?payment=pending`,
    serverUrl: `${SITE_URL}/api/webhooks/liqpay`,
    subscribe: { periodicity: "month", startDate: new Date() },
  });

  return NextResponse.json({ action: "https://www.liqpay.ua/api/3/checkout", data: checkout.data, signature: checkout.signature });
}
