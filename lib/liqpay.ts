/**
 * lib/liqpay.ts
 *
 * ROADMAP-11: LiqPay як заміна WayForPay — головна причина заміни:
 * WayForPay Purchase-флоу редіректить на secure.wayforpay.com (чужий
 * домен, користувачу не подобається), LiqPay натомість дає вбудований
 * JS-віджет (checkout.js), що монтується ПРЯМО в нашу сторінку без
 * редіректу взагалі.
 *
 * ПІДГОТОВКА НАПЕРЕД (2026-09-26) — користувач подався на відкриття
 * додаткового рахунку в ПриватБанку для отримання реквізитів LiqPay,
 * реальних public_key/private_key ще немає. Весь цей файл і залежні
 * роути написані й типізовані, але НЕІНІЦІАЛІЗОВАНІ — isLiqPayConfigured()
 * поверне false, доки LIQPAY_PUBLIC_KEY/LIQPAY_PRIVATE_KEY не задані як
 * змінні середовища, і жоден з нових роутів не активний без них (той
 * самий підхід fail-closed, що й у lib/wayforpay.ts). Живого платежу
 * ЩЕ НЕ РОБИЛИ — на відміну від WayForPay (перевірено реальним 2₴
 * платежем 2026-09-09), цю інтеграцію треба буде так само перевірити
 * тестовим платежем через /admin, щойно з'являться реальні ключі.
 *
 * Офіційна документація: www.liqpay.ua/documentation/api/aquiring/checkout/doc
 * (Checkout-запит) і .../callback/doc (сервер-колбек).
 */

import crypto from "crypto";

const PUBLIC_KEY = process.env.LIQPAY_PUBLIC_KEY;
const PRIVATE_KEY = process.env.LIQPAY_PRIVATE_KEY;

export function isLiqPayConfigured(): boolean {
  return !!PUBLIC_KEY && !!PRIVATE_KEY;
}

// LiqPay: signature = base64(sha1(private_key + data + private_key)) —
// НЕ hex, на відміну від HMAC_MD5 у WayForPay (lib/wayforpay.ts). "sha1"
// тут звичайний хеш конкатенованого рядка, не HMAC.
function sign(data: string): string {
  if (!PRIVATE_KEY) throw new Error("LIQPAY_PRIVATE_KEY не задано");
  return crypto.createHash("sha1").update(PRIVATE_KEY + data + PRIVATE_KEY).digest("base64");
}

export type LiqPayCheckoutParams = {
  orderId: string;
  amount: number;
  currency: "UAH";
  description: string;
  resultUrl: string;
  serverUrl: string;
  // Регулярна (щомісячна) підписка — LiqPay сам повторює списання за
  // розкладом (action:"subscribe"), аналог regularMode у WayForPay.
  // Разовий тестовий платіж (adminCheckoutTest) лишає subscribe
  // невизначеним — action:"pay".
  subscribe?: { periodicity: "month"; startDate: Date };
};

export type LiqPayCheckoutData = { data: string; signature: string; publicKey: string };

/**
 * Формує data+signature для checkout.js (LiqPayCheckout.init({data,
 * signature, embedTo, ...})) — фронтенд монтує віджет ПРЯМО на сторінці,
 * без редіректу на liqpay.ua.
 */
export function buildLiqPayCheckout(params: LiqPayCheckoutParams): LiqPayCheckoutData {
  if (!isLiqPayConfigured()) {
    throw new Error("LiqPay не налаштовано (немає LIQPAY_PUBLIC_KEY/LIQPAY_PRIVATE_KEY)");
  }

  const payload: Record<string, unknown> = {
    version: 3,
    public_key: PUBLIC_KEY,
    action: params.subscribe ? "subscribe" : "pay",
    amount: params.amount,
    currency: params.currency,
    description: params.description,
    order_id: params.orderId,
    result_url: params.resultUrl,
    server_url: params.serverUrl,
    language: "uk",
    // 2026-10-02 (відповідь підтримки LiqPay: "якщо параметр не переданий,
    // застосовуються налаштування магазину, вкладка Checkout") — явно
    // перелічуємо способи оплати, замість покладатись на дефолт кабінету,
    // де apay (Apple Pay), схоже, не був увімкнений навіть після
    // верифікації домену. card — завжди базовий, apay/gpay/privat24 —
    // додаткові способи, які вже бачили на самому віджеті раніше.
    paytypes: "card,apay,gpay,privat24",
  };

  if (params.subscribe) {
    payload.subscribe = 1;
    payload.subscribe_periodicity = params.subscribe.periodicity;
    // Формат за документацією LiqPay: "YYYY-MM-DD HH:mm:ss".
    const d = params.subscribe.startDate;
    const pad = (n: number) => String(n).padStart(2, "0");
    payload.subscribe_date_start = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }

  const data = Buffer.from(JSON.stringify(payload), "utf8").toString("base64");
  const signature = sign(data);
  return { data, signature, publicKey: PUBLIC_KEY! };
}

// Поля, які реально приходять у декодованому data колбека — за
// документацією LiqPay ("Параметри відповіді"). status: "success" |
// "failure" | "error" | "reversed" | "subscribed" | "unsubscribed" |
// "wait_accept" | "processing" | ... (повний список у документації).
export type LiqPayCallbackData = {
  order_id: string;
  status: string;
  amount?: number;
  currency?: string;
  payment_id?: number;
  err_code?: string;
  err_description?: string;
  [key: string]: unknown;
};

/**
 * Перевіряє підпис колбека (POST data+signature, form-encoded на
 * server_url) і повертає розкодований payload. Повертає null, якщо
 * підпис не збігається — НІКОЛИ не довіряти колбеку без цієї перевірки,
 * інакше будь-хто міг би самостійно надіслати підроблений "success".
 */
export function verifyAndDecodeLiqPayCallback(data: string, signature: string): LiqPayCallbackData | null {
  if (!isLiqPayConfigured()) return null;
  const expected = sign(data);
  if (expected !== signature) return null;
  try {
    return JSON.parse(Buffer.from(data, "base64").toString("utf8"));
  } catch {
    return null;
  }
}
