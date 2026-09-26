"use client";

/**
 * app/pricing/PricingCheckoutButton.tsx
 *
 * "Перейти на Pro" на /pricing раніше був звичайним <Link href="/account">
 * — вів у кабінет, де треба було натиснути ЩЕ РАЗ ту саму кнопку, щоб
 * реально піти на оплату (знайдено користувачем 2026-09-19: "веде в ЛК,
 * треба щоб вела на сторінку оплати"). Та сама логіка checkout, що в
 * account/page.tsx (startCheckout) — сабмітимо приховану форму на
 * WayForPay напряму, без проміжного кліку.
 *
 * Якщо сесії нема (анонімний відвідувач) — оплатити без акаунту
 * неможливо, тому ведемо на /account: layout застосунку сам відправить
 * на /login, а після входу людина вже на сторінці з тією ж кнопкою.
 */

import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";

const GREEN = "#1F7A4D";
const WHITE = "#FFFFFF";

export default function PricingCheckoutButton({ plan, label }: { plan: "pro" | "enterprise"; label: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleClick() {
    setError(null);
    setLoading(true);
    track("cta_click", { label: `pricing_checkout_${plan}` });
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        router.push("/account");
        return;
      }
      const res = await fetch("/api/checkout/create", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ plan }),
      });
      const body = await res.json();
      if (res.status !== 200) {
        setError(body.error ?? "Не вдалось почати оплату.");
        return;
      }
      const form = document.createElement("form");
      form.method = "POST";
      form.action = body.action;
      for (const [key, value] of Object.entries(body.fields)) {
        const values = Array.isArray(value) ? value : [value];
        for (const v of values) {
          const input = document.createElement("input");
          input.type = "hidden";
          input.name = key;
          input.value = String(v);
          form.appendChild(input);
        }
      }
      document.body.appendChild(form);
      form.submit();
    } catch {
      setError("Не вдалось звʼязатись із сервером оплати.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ marginTop: 28 }}>
      <button
        type="button"
        onClick={handleClick}
        disabled={loading}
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
          cursor: loading ? "default" : "pointer",
          opacity: loading ? 0.7 : 1,
        }}
      >
        {loading ? "Зачекай..." : label}
      </button>
      {error && <div style={{ color: "#C0392B", fontSize: 12.5, marginTop: 8, textAlign: "center" }}>{error}</div>}
    </div>
  );
}
