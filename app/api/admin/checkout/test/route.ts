/**
 * app/api/admin/checkout/test/route.ts
 *
 * Тестовий платіж WayForPay на мінімальну суму — та сама логіка й той
 * самий вебхук/підпис, що й у реальному /api/checkout/create, щоб
 * перевірити весь ланцюжок наживо (форма → 3DS → вебхук → payment_events),
 * не витрачаючи повну вартість підписки (899₴) на кожну перевірку.
 *
 * СВІДОМО без regularMode — одноразовий платіж, а не оформлення
 * регулярного щомісячного списання (інакше тестова картка почала б
 * списувати ту саму суму щомісяця).
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, adminSupabaseAdmin } from "@/lib/admin";
import { buildPurchaseForm, isWayForPayConfigured } from "@/lib/wayforpay";

const SITE_URL = process.env.SITE_URL ?? "https://tender-intel-blue.vercel.app";
const TEST_AMOUNT_UAH = 2;

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.ok === false) return auth.response;

  if (!isWayForPayConfigured()) {
    return NextResponse.json(
      { error: "Оплата ще не підключена — очікуємо реквізити мерчанта WayForPay." },
      { status: 503 }
    );
  }

  const token = req.headers.get("authorization")!.slice("Bearer ".length);
  const { data: userData } = await adminSupabaseAdmin.auth.getUser(token);
  if (!userData?.user) return NextResponse.json({ error: "Недійсна сесія" }, { status: 401 });
  const user = userData.user;

  const orderReference = `test-${user.id}-${Date.now()}`;
  const orderDate = Math.floor(Date.now() / 1000);

  const { error: dbError } = await adminSupabaseAdmin.from("subscriptions").insert({
    user_id: user.id,
    plan: "pro_test",
    status: "inactive",
    wayforpay_order_ref: orderReference,
  });
  if (dbError) {
    console.error("admin/checkout/test: не вдалось створити тестовий запис:", dbError);
    return NextResponse.json({ error: "Внутрішня помилка, спробуй ще раз" }, { status: 500 });
  }

  const form = buildPurchaseForm({
    orderReference,
    orderDate,
    amount: TEST_AMOUNT_UAH,
    currency: "UAH",
    productName: [`TenderIntel — тестовий платіж (${TEST_AMOUNT_UAH} ₴, перевірка інтеграції)`],
    productPrice: [TEST_AMOUNT_UAH],
    productCount: [1],
    clientEmail: user.email ?? undefined,
    // Той самий фікс, що й у checkout/create — WayForPay повертає POST-ом,
    // пряме посилання на сторінку падало з "Failed to find Server Action".
    returnUrl: `${SITE_URL}/api/checkout/return?to=${encodeURIComponent("/admin?payment_test=done")}`,
    serviceUrl: `${SITE_URL}/api/webhooks/wayforpay`,
  });

  return NextResponse.json({ action: "https://secure.wayforpay.com/pay", fields: form });
}
