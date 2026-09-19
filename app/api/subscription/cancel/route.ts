/**
 * app/api/subscription/cancel/route.ts
 *
 * Самостійне скасування підписки з кабінету — /pricing FAQ обіцяв це від
 * початку ("керування в особистому кабінеті"), але реалізації не було
 * взагалі (знайдено 2026-09-19). Викликає WayForPay Regular API
 * (requestType REMOVE) — це зупиняє МАЙБУТНІ списання. Доступ лишається
 * до кінця вже оплаченого періоду (current_period_end) — статус
 * переходить у "cancelled", а не одразу "inactive", саме щоб
 * lib/aiUsageLimit.ts продовжував рахувати Pro активним до цієї дати.
 *
 * НІКОЛИ не позначаємо підписку скасованою в базі, якщо виклик до
 * WayForPay реально не підтвердив скасування — інакше користувач думає,
 * що відписався, а картку однаково спишуть наступного місяця.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { cancelRegularPayment, isRegularApiConfigured } from "@/lib/wayforpay";

const supabaseAdmin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return NextResponse.json({ error: "Потрібно увійти в акаунт" }, { status: 401 });
  }
  const { data: userData, error: authError } = await supabaseAdmin.auth.getUser(authHeader.slice("Bearer ".length));
  if (authError || !userData?.user) {
    return NextResponse.json({ error: "Недійсна сесія" }, { status: 401 });
  }
  const user = userData.user;

  if (!isRegularApiConfigured()) {
    return NextResponse.json(
      { error: "Автоматичне скасування ще не підключено. Напиши нам на пошту з контактів — скасуємо вручну." },
      { status: 503 }
    );
  }

  // Найсвіжіший запис — checkout/create вставляє новий рядок на КОЖНУ
  // спробу оплати (включно з невдалими), тож "активна" підписка — не
  // обов'язково останній рядок за замовчуванням без сортування.
  const { data: sub, error: subError } = await supabaseAdmin
    .from("subscriptions")
    .select("id, status, wayforpay_order_ref, current_period_end")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (subError || !sub) {
    return NextResponse.json({ error: "Активної підписки не знайдено" }, { status: 404 });
  }
  if (sub.status !== "active") {
    return NextResponse.json({ error: "Підписка вже неактивна" }, { status: 400 });
  }
  if (!sub.wayforpay_order_ref) {
    return NextResponse.json({ error: "Немає номера замовлення для цієї підписки" }, { status: 500 });
  }

  // result.success === false (не !result.success) — цей проєкт компілюється
  // без strict/strictNullChecks (tsconfig.json), де негація boolean-
  // дискримінанта union-типу мовчки НЕ звужує тип (TS2339 на властивості
  // другої гілки); явне порівняння з літералом звужує коректно завжди.
  // Той самий ідіом уже стоїть у lib/admin.ts (auth.ok === false).
  const result = await cancelRegularPayment(sub.wayforpay_order_ref);
  if (result.success === false) {
    console.error("subscription/cancel: WayForPay відмовив:", result.reason);
    return NextResponse.json({ error: `Не вдалось скасувати: ${result.reason}` }, { status: 502 });
  }

  const { error: updateError } = await supabaseAdmin
    .from("subscriptions")
    .update({ status: "cancelled", updated_at: new Date().toISOString() })
    .eq("id", sub.id);
  if (updateError) {
    console.error("subscription/cancel: WayForPay скасував, але запис у базі не оновився:", updateError);
    return NextResponse.json(
      { error: "Скасовано на боці WayForPay, але сталась помилка запису — напиши нам, щоб перевірити." },
      { status: 500 }
    );
  }

  return NextResponse.json({ success: true, activeUntil: sub.current_period_end });
}
