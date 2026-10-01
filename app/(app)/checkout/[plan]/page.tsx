"use client";

/**
 * app/(app)/checkout/[plan]/page.tsx
 *
 * 2026-09-30: перша ітерація прев'ю LiqPay була модалкою в /admin —
 * користувач хотів окрему сторінку, а не спливне вікно ("думав це
 * будуть отдельні сторінки а не просто вікно"). Ця сторінка — те, чим
 * зрештою стане реальний checkout, коли LiqPay піде в прод: власна
 * TenderIntel-сторінка з вбудованим checkout.js-віджетом (без
 * редіректу на liqpay.ua, на відміну від WayForPay-форми). Живе під
 * /(app)/, тому автоматично успадковує гейт автентифікації й AppShell
 * з app/(app)/layout.tsx — окремо його тут не пишемо.
 *
 * Живиться тим самим /api/checkout/create-liqpay, що вже рахує
 * справжні суми 899₴/3900₴ — це не окрема "тестова" гілка, а той самий
 * шлях, який лишиться, коли кнопку на /pricing переключимо з WayForPay.
 */

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Script from "next/script";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const INK = "#1C1B1A";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const WHITE = "#FFFFFF";

const WIDGET_MOUNT_ID = "liqpay-checkout-widget";

const PLAN_INFO = {
  pro: {
    title: "Pro",
    subtitle: "Для тих, хто регулярно подається на тендери чи аукціони",
    price: "899 ₴",
    period: "/ місяць",
    gradient: "linear-gradient(160deg, #0A0A0A 0%, #171717 100%)",
    features: [
      "Необмежені AI-чернетки заявок",
      "Необмежений AI-аналіз документів (тендери й лоти)",
      "Необмежений чат з AI — по тендеру чи лоту",
      "Claude — новіша й точніша AI-модель",
      "Пріоритетна підтримка",
    ],
  },
  enterprise: {
    title: "Enterprise",
    subtitle: "Для команд і продуктів на наших даних",
    price: "3 900 ₴",
    period: "/ місяць",
    gradient: "linear-gradient(160deg, #0A0A0A 0%, #0F2A1D 60%, #123726 100%)",
    features: [
      "Усе з Pro",
      "Команда без обмежень на кількість учасників",
      "Повний доступ до API (без окремої оплати)",
      "Спільний Bid Pipeline для всієї команди",
      "Персональна підтримка й онбординг",
    ],
  },
} as const;

export default function CheckoutPlanPage() {
  const params = useParams<{ plan: string }>();
  const router = useRouter();
  const plan: "pro" | "enterprise" = params.plan === "enterprise" ? "enterprise" : "pro";
  const info = PLAN_INFO[plan];

  const [scriptReady, setScriptReady] = useState(false);
  const [checkout, setCheckout] = useState<{ data: string; signature: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 2026-09-30: якщо checkout.js уже був завантажений раніше на іншій
  // сторінці (напр. /admin) в тій самій вкладці, next/script дедуплікує
  // <script>-тег і НЕ гарантує повторний виклик onLoad для нового
  // монтування компонента — scriptReady лишався б false назавжди, і
  // віджет мовчки не монтувався (знайдено користувачем: порожній блок
  // оплати, без помилки й без "Готую оплату…"). Перевіряємо напряму при
  // монтуванні + короткий polling, незалежно від onLoad.
  useEffect(() => {
    if ((window as any).LiqPayCheckout) {
      setScriptReady(true);
      return;
    }
    const id = setInterval(() => {
      if ((window as any).LiqPayCheckout) {
        setScriptReady(true);
        clearInterval(id);
      }
    }, 200);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      setLoading(true);
      setError(null);
      setCheckout(null);
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        if (!cancelled) {
          setError("Спочатку увійди в акаунт.");
          setLoading(false);
        }
        return;
      }
      try {
        const res = await fetch("/api/checkout/create-liqpay", {
          method: "POST",
          headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ plan }),
        });
        const body = await res.json();
        if (cancelled) return;
        if (res.status !== 200) {
          setError(body.error ?? "Не вдалось почати оплату.");
        } else {
          setCheckout({ data: body.data, signature: body.signature });
        }
      } catch {
        if (!cancelled) setError("Не вдалось звʼязатись із сервером оплати.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    run();
    return () => {
      cancelled = true;
    };
  }, [plan]);

  // Монтуємо віджет, щойно є і checkout-дані, і завантажений checkout.js.
  useEffect(() => {
    if (!checkout || !scriptReady) return;
    const w = window as any;
    if (!w.LiqPayCheckout) return;
    const container = document.getElementById(WIDGET_MOUNT_ID);
    if (!container) return;
    container.innerHTML = "";
    w.LiqPayCheckout.init({
      data: checkout.data,
      signature: checkout.signature,
      embedTo: `#${WIDGET_MOUNT_ID}`,
      mode: "embed",
      language: "uk",
    }).on("liqpay.callback", (d: any) => {
      console.log("liqpay.callback", d);
    });
  }, [checkout, scriptReady]);

  return (
    <div style={{ maxWidth: 980, margin: "0 auto", padding: "48px 32px 80px" }}>
      {/* checkout-grid: minmax(260px,380px) + 1fr не влазить на вузькому
          екрані (260px+gap+віджет ширше за viewport) — знайдено
          скріншотом користувача: сторінка зсунута вбік, сам LiqPay-віджет
          стиснутий у вузьку колонку, текст "TenderIntel Pro" розбився по
          літерах. На мобільному — одна колонка. */}
      <style>{`
        @media (max-width: 760px) {
          .checkout-grid { grid-template-columns: 1fr !important; }
        }
      `}</style>
      <Script src="https://static.liqpay.ua/libjs/checkout.js" strategy="afterInteractive" onLoad={() => setScriptReady(true)} />

      <button
        onClick={() => router.push("/pricing")}
        style={{ background: "none", border: "none", color: MUTED, fontSize: 13.5, cursor: "pointer", padding: 0, marginBottom: 24 }}
      >
        ← Всі тарифи
      </button>

      <div style={{ fontSize: 11, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 600, marginBottom: 10 }}>
        Оплата
      </div>
      <h1 style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(26px, 3.5vw, 36px)", marginBottom: 40, color: INK }}>
        Підключення тарифу {info.title}
      </h1>

      <div className="checkout-grid" style={{ display: "grid", gridTemplateColumns: "minmax(260px, 380px) 1fr", gap: 28 }}>
        {/* Картка тарифу — той самий вигляд, що на /pricing, для впізнаваності */}
        <div style={{ background: info.gradient, color: WHITE, borderRadius: 24, padding: "32px 28px", height: "fit-content" }}>
          <div style={{ fontFamily: "'Italiana', serif", fontWeight: 400, fontSize: 25, letterSpacing: 1, textTransform: "uppercase", marginBottom: 6 }}>
            {info.title}
          </div>
          <div style={{ color: "#B9BDB8", fontSize: 13.5, marginBottom: 20 }}>{info.subtitle}</div>
          <div style={{ fontSize: 36, fontWeight: 200, letterSpacing: -0.5, fontVariantNumeric: "tabular-nums", marginBottom: 22 }}>
            {info.price}
            <span style={{ fontSize: 14, color: "#B9BDB8", fontWeight: 400 }}> {info.period}</span>
          </div>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, fontSize: 13.5, lineHeight: 2 }}>
            {info.features.map((f) => (
              <li key={f} style={{ display: "flex", gap: 8 }}>
                <span style={{ color: GREEN, fontWeight: 700 }}>✓</span>
                <span>{f}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Сама оплата — TenderIntel-рамка, LiqPay-віджет усередині */}
        <div style={{ background: WHITE, border: `1px solid ${LINE}`, borderRadius: 24, padding: "28px 28px 32px" }}>
          <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 19, color: INK, marginBottom: 4 }}>
            Дані для оплати
          </div>
          <div style={{ color: MUTED, fontSize: 13, marginBottom: 22 }}>
            Оплата захищена — картку обробляє безпосередньо LiqPay, ми її не бачимо й не зберігаємо.
          </div>

          {loading && <div style={{ color: MUTED, fontSize: 14, textAlign: "center", padding: "40px 0" }}>Готую оплату…</div>}
          {error && (
            <div style={{ color: "#C0392B", fontSize: 13.5, textAlign: "center", padding: "24px 0" }}>
              {error}
              {error === "Спочатку увійди в акаунт." && (
                <div style={{ marginTop: 12 }}>
                  <button
                    onClick={() => router.push("/login")}
                    style={{ padding: "9px 16px", borderRadius: 100, background: GREEN, color: WHITE, border: "none", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
                  >
                    Увійти
                  </button>
                </div>
              )}
            </div>
          )}
          <div id={WIDGET_MOUNT_ID} />
        </div>
      </div>
    </div>
  );
}
