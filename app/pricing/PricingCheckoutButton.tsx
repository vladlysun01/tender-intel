"use client";

/**
 * app/pricing/PricingCheckoutButton.tsx
 *
 * "Перейти на Pro" на /pricing раніше був звичайним <Link href="/account">
 * — вів у кабінет, де треба було натиснути ЩЕ РАЗ ту саму кнопку, щоб
 * реально піти на оплату (знайдено користувачем 2026-09-19: "веде в ЛК,
 * треба щоб вела на сторінку оплати").
 *
 * 2026-10-01 (явний запит користувача: "вей фор пей... так не працює,
 * будем використовувати лише лік пей") — замість form-POST на WayForPay
 * (secure.wayforpay.com, чужий домен) просто ведемо на
 * /checkout/[plan] — ту саму сторінку з вбудованим LiqPay-віджетом, яку
 * вже перевірено реальним платежем. Сама сторінка сама перевіряє сесію
 * (показує "Увійти", якщо її нема) — тут більше не треба дублювати цю
 * перевірку чи збирати WayForPay-форму руками.
 */

import { useRouter } from "next/navigation";
import { track } from "@/lib/track";

const GREEN = "#1F7A4D";
const WHITE = "#FFFFFF";

export default function PricingCheckoutButton({ plan, label }: { plan: "pro" | "enterprise"; label: string }) {
  const router = useRouter();

  function handleClick() {
    track("cta_click", { label: `pricing_checkout_${plan}` });
    router.push(`/checkout/${plan}`);
  }

  return (
    <div style={{ marginTop: 28 }}>
      <button
        type="button"
        onClick={handleClick}
        style={{
          display: "block",
          width: "100%",
          boxSizing: "border-box",
          textAlign: "center",
          padding: "13px",
          borderRadius: 100,
          background: GREEN,
          color: WHITE,
          border: "none",
          fontWeight: 700,
          fontSize: 14,
          fontFamily: "inherit",
          cursor: "pointer",
        }}
      >
        {label}
      </button>
    </div>
  );
}
