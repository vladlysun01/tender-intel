/**
 * lib/wayforpay.ts
 *
 * Інтеграція з WayForPay (wiki.wayforpay.com) для щомісячної підписки
 * Pro (899 ₴/міс). Написано за офіційною документацією, БЕЗ доступу
 * до реальних merchantAccount/merchantSecretKey — ключі ще не отримані
 * від користувача (магазин у WayForPay щойно створюється).
 *
 * ⚠️ НЕ ПЕРЕВІРЕНО НАЖИВО. Коли зʼявляться реальні ключі — обовʼязково
 * зробити один тестовий платіж (можна мінімальною сумою) і звірити:
 * 1) чи форма Purchase взагалі приймається (сигнатура рахується правильно),
 * 2) чи прилітає вебхук на /api/webhooks/wayforpay і чи проходить
 *    перевірка його підпису,
 * 3) чи справді спрацьовує повторне списання через regularMode за місяць
 *    (це швидко не перевірити — лишається довірою до їхньої документації).
 *
 * Якщо будь-що з цього піде не так — спочатку звіряти з живою
 * документацією (вона могла змінитись), а не міняти код навмання.
 */

import crypto from "crypto";

const MERCHANT_ACCOUNT = process.env.WAYFORPAY_MERCHANT_ACCOUNT;
const MERCHANT_SECRET_KEY = process.env.WAYFORPAY_MERCHANT_SECRET_KEY;
// Домен має ЗБІГАТИСЯ з доменом, який вказаний при створенні магазину в
// кабінеті WayForPay (merchantDomainName) — інакше підпис або сама
// покупка можуть відхилятись.
const MERCHANT_DOMAIN = process.env.WAYFORPAY_MERCHANT_DOMAIN ?? "tender-intel-blue.vercel.app";

export function isWayForPayConfigured(): boolean {
  return !!MERCHANT_ACCOUNT && !!MERCHANT_SECRET_KEY;
}

function hmacMd5(message: string): string {
  if (!MERCHANT_SECRET_KEY) throw new Error("WAYFORPAY_MERCHANT_SECRET_KEY не задано");
  return crypto.createHmac("md5", MERCHANT_SECRET_KEY).update(message, "utf8").digest("hex");
}

export type PurchaseParams = {
  orderReference: string;
  orderDate: number; // unix seconds
  amount: number;
  currency: "UAH";
  productName: string[];
  productPrice: number[];
  productCount: number[];
  clientEmail?: string;
  returnUrl: string;
  serviceUrl: string;
  // Регулярний (щомісячний) платіж — WayForPay сам повторює списання
  // за розкладом, без потреби зберігати картку/токен на нашому боці.
  regularMode?: "monthly";
  regularAmount?: number;
  dateNext?: string; // формат DD.MM.YYYY — дата НАСТУПНОГО списання
};

/**
 * Формує повний набір полів для форми Purchase (POST на
 * https://secure.wayforpay.com/pay) разом з підписом.
 *
 * Підпис (merchantSignature) — HMAC_MD5 від рядка, зібраного через ';'
 * з: merchantAccount, merchantDomainName, orderReference, orderDate,
 * amount, currency, далі productName[], productCount[], productPrice[]
 * КОЖЕН масив — по всіх елементах підряд, у такому порядку масивів.
 * (Джерело: офіційна документація wiki.wayforpay.com, розділ Purchase.)
 */
export function buildPurchaseForm(params: PurchaseParams): Record<string, string | number> {
  if (!isWayForPayConfigured()) {
    throw new Error("WayForPay не налаштовано (немає merchantAccount/merchantSecretKey)");
  }

  const signatureParts = [
    MERCHANT_ACCOUNT!,
    MERCHANT_DOMAIN,
    params.orderReference,
    String(params.orderDate),
    String(params.amount),
    params.currency,
    ...params.productName,
    ...params.productCount.map(String),
    ...params.productPrice.map(String),
  ];
  const merchantSignature = hmacMd5(signatureParts.join(";"));

  const form: Record<string, string | number> = {
    merchantAccount: MERCHANT_ACCOUNT!,
    merchantDomainName: MERCHANT_DOMAIN,
    merchantTransactionSecureType: "AUTO",
    merchantSignature,
    orderReference: params.orderReference,
    orderDate: params.orderDate,
    amount: params.amount,
    currency: params.currency,
    "productName[]": params.productName,
    "productPrice[]": params.productPrice,
    "productCount[]": params.productCount,
    returnUrl: params.returnUrl,
    serviceUrl: params.serviceUrl,
    language: "UA",
  } as any;

  if (params.clientEmail) form.clientEmail = params.clientEmail;
  if (params.regularMode) {
    form.regularMode = params.regularMode;
    form.regularAmount = params.regularAmount!;
    form.dateNext = params.dateNext!;
  }

  return form;
}

export type CallbackPayload = {
  merchantAccount: string;
  orderReference: string;
  amount: number;
  currency: string;
  authCode?: string;
  cardPan?: string;
  transactionStatus: string; // "Approved" | "Declined" | "Expired" | ...
  reasonCode: number;
  merchantSignature: string;
};

/**
 * Перевірка підпису вебхука — HMAC_MD5 від merchantAccount;orderReference;
 * amount;currency;authCode;cardPan;transactionStatus;reasonCode.
 * НІКОЛИ не довіряти вебхуку без цієї перевірки — інакше будь-хто міг би
 * надіслати підроблений "Approved" на наш serviceUrl і активувати собі Pro.
 */
export function verifyCallbackSignature(payload: CallbackPayload): boolean {
  const parts = [
    payload.merchantAccount,
    payload.orderReference,
    String(payload.amount),
    payload.currency,
    payload.authCode ?? "",
    payload.cardPan ?? "",
    payload.transactionStatus,
    String(payload.reasonCode),
  ];
  const expected = hmacMd5(parts.join(";"));
  return expected === payload.merchantSignature;
}

/**
 * Відповідь, яку WayForPay ЧЕКАЄ у тілі нашої відповіді на вебхук —
 * без цього вони вважатимуть доставку невдалою і повторюватимуть запит.
 */
export function buildAckResponse(orderReference: string) {
  const time = Math.floor(Date.now() / 1000);
  const signature = hmacMd5([orderReference, "accept", String(time)].join(";"));
  return { orderReference, status: "accept", time, signature };
}
