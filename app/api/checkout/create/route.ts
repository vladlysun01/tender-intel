/**
 * app/api/checkout/create/route.ts
 *
 * Створює платіжну форму WayForPay для оформлення підписки Pro
 * (899 ₴/міс, регулярне щомісячне списання). Фронтенд (кнопка на
 * /account) викликає це, отримує назад набір полів і сам сабмітить
 * прихований <form method="POST" action="https://secure.wayforpay.com/pay">
 * з цими полями — так само, як задокументовано в офіційному Purchase-флоу.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { buildPurchaseForm, isWayForPayConfigured } from "@/lib/wayforpay";

const supabaseAdmin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

const PRO_PRICE_UAH = 899;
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

  // orderReference несе user_id у собі не для логіки (шукаємо по
  // wayforpay_order_ref у базі), а просто щоб вручну впізнати замовлення
  // в звітах WayForPay при діагностиці проблем.
  const orderReference = `pro-${user.id}-${Date.now()}`;
  const orderDate = Math.floor(Date.now() / 1000);

  const { error: dbError } = await supabaseAdmin.from("subscriptions").insert({
    user_id: user.id,
    plan: "pro",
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
    amount: PRO_PRICE_UAH,
    currency: "UAH",
    productName: ["TenderIntel Pro — місячна підписка"],
    productPrice: [PRO_PRICE_UAH],
    productCount: [1],
    clientEmail: user.email ?? undefined,
    returnUrl: `${SITE_URL}/account?payment=pending`,
    serviceUrl: `${SITE_URL}/api/webhooks/wayforpay`,
    regularMode: "monthly",
    regularAmount: PRO_PRICE_UAH,
    dateNext: formatDateNext(),
  });

  return NextResponse.json({ action: "https://secure.wayforpay.com/pay", fields: form });
}
