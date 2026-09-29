"use client";

/**
 * app/LiqPayCheckoutModal.tsx
 *
 * 2026-09-30: перше живе прев'ю LiqPay checkout.js-віджета в /admin
 * відкривало платіжну форму просто "голою" на сторінці — робоче, але не
 * те, що зрештою побачить платний клієнт на /pricing. Цей компонент —
 * стилізована під TenderIntel "рамка" (той самий GREEN/Fraunces/картки,
 * що на /pricing) навколо того самого віджета: сам LiqPay рендерить
 * поля картки/Pay24/Google Pay зсередини (це вже їхній UI, не наш —
 * перестилізувати зсередини неможливо), але заголовок, підвал і сама
 * "рамка" — повністю наші.
 *
 * Переюзабельний: приймає готові { data, signature } (з
 * /api/checkout/create-liqpay чи /api/admin/checkout/test-liqpay) і сам
 * монтує/розмонтовує віджет при відкритті/закритті — виклику лишається
 * тільки підготувати checkout і передати сюди.
 */

import { useEffect } from "react";

const GREEN = "#1F7A4D";
const INK = "#1C1B1A";
const LINE = "#E4E3DF";
const MUTED = "#87877F";

const WIDGET_MOUNT_ID = "liqpay-modal-widget";

export type LiqPayCheckoutModalProps = {
  open: boolean;
  title: string;
  subtitle: string;
  priceLabel: string;
  checkout: { data: string; signature: string } | null;
  loading: boolean;
  error: string | null;
  scriptReady: boolean;
  onClose: () => void;
};

export default function LiqPayCheckoutModal({
  open,
  title,
  subtitle,
  priceLabel,
  checkout,
  loading,
  error,
  scriptReady,
  onClose,
}: LiqPayCheckoutModalProps) {
  // Монтуємо checkout.js-віджет, щойно є і дані оплати, і завантажений
  // скрипт, і сам контейнер вже в DOM (тобто модалка відкрита). Чистимо
  // контейнер при кожному новому checkout, щоб не дублювати віджет.
  useEffect(() => {
    if (!open || !checkout || !scriptReady) return;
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
  }, [open, checkout, scriptReady]);

  useEffect(() => {
    if (!open) {
      const container = document.getElementById(WIDGET_MOUNT_ID);
      if (container) container.innerHTML = "";
    }
  }, [open]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(10,10,10,0.55)",
        backdropFilter: "blur(4px)",
        WebkitBackdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
        padding: 20,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "#FFFFFF",
          borderRadius: 24,
          maxWidth: 460,
          width: "100%",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          boxShadow: "0 32px 60px -20px rgba(15,20,18,0.45), 0 10px 22px -8px rgba(15,20,18,0.25)",
        }}
      >
        <div style={{ padding: "26px 28px 20px", borderBottom: `1px solid ${LINE}`, position: "relative", flexShrink: 0 }}>
          <button
            onClick={onClose}
            aria-label="Закрити"
            style={{
              position: "absolute",
              top: 18,
              right: 20,
              width: 30,
              height: 30,
              borderRadius: "50%",
              border: "none",
              background: "#F3F3F1",
              color: MUTED,
              fontSize: 17,
              lineHeight: 1,
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            ×
          </button>
          <div style={{ fontSize: 11, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 600, marginBottom: 8 }}>
            TenderIntel
          </div>
          <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 23, color: INK, marginBottom: 4 }}>
            {title}
          </div>
          <div style={{ color: MUTED, fontSize: 13.5 }}>{subtitle}</div>
          <div style={{ fontVariantNumeric: "tabular-nums", fontSize: 15, fontWeight: 600, color: GREEN, marginTop: 10 }}>
            {priceLabel}
          </div>
        </div>

        <div style={{ padding: "22px 24px 26px", overflowY: "auto" }}>
          {loading && (
            <div style={{ color: MUTED, fontSize: 14, textAlign: "center", padding: "30px 0" }}>Готую оплату…</div>
          )}
          {error && (
            <div style={{ color: "#C0392B", fontSize: 13.5, textAlign: "center", padding: "20px 0" }}>{error}</div>
          )}
          <div id={WIDGET_MOUNT_ID} />
        </div>
      </div>
    </div>
  );
}
