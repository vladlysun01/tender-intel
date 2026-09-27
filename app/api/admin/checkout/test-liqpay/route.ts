/**
 * app/api/admin/checkout/test-liqpay/route.ts
 *
 * ROADMAP-11 (LiqPay, підготовка наперед — 2026-09-26). Дзеркало
 * app/api/admin/checkout/test/route.ts (WayForPay) — тестовий разовий
 * платіж на мінімальну суму, щоб перевірити весь ланцюжок наживо
 * (форма → LiqPay → вебхук → payment_events), щойно з'являться реальні
 * LIQPAY_PUBLIC_KEY/LIQPAY_PRIVATE_KEY. До того isLiqPayConfigured()
 * повертає false і роут просто відмовляє з 503 — нічого не активовано
 * випадково.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, adminSupabaseAdmin } from "@/lib/admin";
import { buildLiqPayCheckout, isLiqPayConfigured } from "@/lib/liqpay";

const SITE_URL = process.env.SITE_URL ?? "https://www.tender-intel.com";
const TEST_AMOUNT_UAH = 2;

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.ok === false) return auth.response;

  if (!isLiqPayConfigured()) {
    return NextResponse.json({ error: "LiqPay ще не підключено — очікуємо public_key/private_key." }, { status: 503 });
  }

  const token = req.headers.get("authorization")!.slice("Bearer ".length);
  const { data: userData } = await adminSupabaseAdmin.auth.getUser(token);
  if (!userData?.user) return NextResponse.json({ error: "Недійсна сесія" }, { status: 401 });
  const user = userData.user;

  const orderId = `liqpay-test-${user.id}-${Date.now()}`;

  const { error: dbError } = await adminSupabaseAdmin.from("subscriptions").insert({
    user_id: user.id,
    plan: "pro_test",
    status: "inactive",
    provider: "liqpay",
    liqpay_order_ref: orderId,
  });
  if (dbError) {
    console.error("admin/checkout/test-liqpay: не вдалось створити тестовий запис:", dbError);
    return NextResponse.json({ error: "Внутрішня помилка, спробуй ще раз" }, { status: 500 });
  }

  // СВІДОМО без subscribe — разовий тестовий платіж, не оформлення
  // регулярної підписки (той самий підхід, що в test/route.ts WayForPay).
  const checkout = buildLiqPayCheckout({
    orderId,
    amount: TEST_AMOUNT_UAH,
    currency: "UAH",
    description: `TenderIntel — тестовий платіж (${TEST_AMOUNT_UAH} ₴, перевірка LiqPay)`,
    resultUrl: `${SITE_URL}/admin?payment_test=done`,
    serverUrl: `${SITE_URL}/api/webhooks/liqpay`,
  });

  return NextResponse.json({ action: "https://www.liqpay.ua/api/3/checkout", data: checkout.data, signature: checkout.signature });
}
