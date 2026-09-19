/**
 * app/api/checkout/create/route.ts
 *
 * Створює платіжну форму WayForPay для оформлення підписки — Pro
 * (899 ₴/міс) або Enterprise (3 900 ₴/міс), обидві регулярні щомісячні
 * списання. Фронтенд (кнопки на /account) викликає це з {plan}, отримує
 * назад набір полів і сам сабмітить прихований
 * <form method="POST" action="https://secure.wayforpay.com/pay"> з цими
 * полями — так само, як задокументовано в офіційному Purchase-флоу.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { buildPurchaseForm, isWayForPayConfigured } from "@/lib/wayforpay";

const supabaseAdmin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

const PLAN_PRICES: Record<string, { amount: number; label: string }> = {
  pro: { amount: 899, label: "TenderIntel Pro — місячна підписка" },
  enterprise: { amount: 3900, label: "TenderIntel Enterprise — місячна підписка" },
};

const SITE_URL = process.env.SITE_URL ?? "https://tender-intel-blue.vercel.app";

function formatDateNext(): string {
  const d = new Date();
  d.setMonth(d.getMonth() + 1);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}.${mm}.${d.getFullYear()}`;
}

export async function POST(req: NextRequest) {
  if (!isWayForPayConfigured()) {
    return NextResponse.json(
      { error: "Оплата ще не підключена — очікуємо реквізити мерчанта WayForPay." },
      { status: 503 }
    );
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

  // orderReference несе назву плану й user_id не для логіки (шукаємо по
  // wayforpay_order_ref у базі), а щоб вручну впізнати замовлення в
  // звітах WayForPay при діагностиці проблем.
  const orderReference = `${plan}-${user.id}-${Date.now()}`;
  const orderDate = Math.floor(Date.now() / 1000);

  const { error: dbError } = await supabaseAdmin.from("subscriptions").insert({
    user_id: user.id,
    plan,
    status: "inactive", // стане "active" тільки після підтвердженого вебхука
    wayforpay_order_ref: orderReference,
  });
  if (dbError) {
    console.error("checkout/create: не вдалось створити запис підписки:", dbError);
    return NextResponse.json({ error: "Внутрішня помилка, спробуй ще раз" }, { status: 500 });
  }

  const form = buildPurchaseForm({
    orderReference,
    orderDate,
    amount: priceInfo.amount,
    currency: "UAH",
    productName: [priceInfo.label],
    productPrice: [priceInfo.amount],
    productCount: [1],
    clientEmail: user.email ?? undefined,
    // WayForPay повертає браузер ЧЕРЕЗ POST, не GET — пряме посилання на
    // сторінку падало з "Failed to find Server Action" (App Router
    // трактує будь-який POST на сторінку як виклик Server Action).
    // /api/checkout/return приймає POST і редіректить на реальну сторінку.
    returnUrl: `${SITE_URL}/api/checkout/return?to=${encodeURIComponent("/account?payment=pending")}`,
    serviceUrl: `${SITE_URL}/api/webhooks/wayforpay`,
    regularMode: "monthly",
    regularAmount: priceInfo.amount,
    dateNext: formatDateNext(),
  });

  return NextResponse.json({ action: "https://secure.wayforpay.com/pay", fields: form });
}
