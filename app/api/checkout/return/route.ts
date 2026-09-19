/**
 * app/api/checkout/return/route.ts
 *
 * Реальний баг, знайдений користувачем 2026-09-19 (тестовий платіж 2₴):
 * WayForPay повертає браузер на returnUrl ЧЕРЕЗ POST (не звичайний GET-
 * редірект) — підтверджено серверними логами Vercel (двічі "POST /admin"
 * → "Failed to find Server Action"). App Router Next.js перехоплює БУДЬ-
 * ЯКИЙ POST на сторінку як спробу викликати Server Action, і оскільки
 * ми такого не реєстр班ли, падає з цією помилкою — той самий баг чекав
 * би й на РЕАЛЬНИХ Pro/Enterprise платежах (returnUrl вів прямо на
 * /account), не лише тестовий.
 *
 * Фікс: returnUrl веде сюди — на API-роут, що приймає і GET, і POST, і
 * просто редіректить (303, щоб браузер зробив наступний запит як GET,
 * а не повторним POST) на реальну сторінку. WayForPay ЩЕ ОКРЕМО й
 * незалежно стукається на serviceUrl (вебхук) — цей роут ніяк не
 * впливає на активацію підписки, лише на те, куди повертається браузер.
 */

import { NextRequest, NextResponse } from "next/server";

const SITE_URL = process.env.SITE_URL ?? "https://tender-intel-blue.vercel.app";

// Білий список — щоб query-параметр "to" не міг стати відкритим
// редіректом на довільний зовнішній сайт.
const ALLOWED_DESTINATIONS = new Set(["/account?payment=pending", "/admin?payment_test=done"]);

function handleReturn(req: NextRequest) {
  const requested = req.nextUrl.searchParams.get("to") ?? "";
  const dest = ALLOWED_DESTINATIONS.has(requested) ? requested : "/account?payment=pending";
  return NextResponse.redirect(`${SITE_URL}${dest}`, 303);
}

export async function GET(req: NextRequest) {
  return handleReturn(req);
}

export async function POST(req: NextRequest) {
  return handleReturn(req);
}
