"use client";

/**
 * app/(app)/sales/account/page.tsx
 *
 * "Мій конвеєр лотів" (SalesPipelineSection) переїхав сюди з /account
 * (2026-09-25, запит користувача: "продажі мають бути в вкладці
 * продажів, видали з тендерів") — раніше /account показував ОБИДВА
 * конвеєри (тендерний і лотів) на одній сторінці незалежно від того, з
 * якої вкладки прийшов користувач, бо /account не починається з
 * "/sales" і AppShell завжди трактував її як контекст "Тендери". Тепер
 * "Мій кабінет" у сайдбарі контекстний (isSales ? /sales/account :
 * /account) — та сама логіка, що вже розділяє сайдбар/вкладки.
 *
 * Профіль/тариф/реферали лишаються ЛИШЕ на /account (спільні для обох
 * вкладок, дублювати нема сенсу) — звідси на них просто посилання.
 */

import Link from "next/link";
import SalesPipelineSection from "@/app/(app)/account/SalesPipelineSection";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";

const cardStyle: React.CSSProperties = {
  border: `1px solid ${LINE}`,
  borderRadius: 14,
  padding: "24px 26px",
};

export default function SalesAccountPage() {
  return (
    <div className="page-pad" style={{ maxWidth: 1400, margin: "0 auto", padding: "60px 24px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Prozorro.Продажі · мій кабінет
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 12, marginBottom: 24 }}>
        <h1 style={{ fontSize: 32, fontWeight: 500 }}>Мій конвеєр лотів</h1>
        <Link href="/account" style={{ fontSize: 13.5, color: MUTED, textDecoration: "none" }}>
          Профіль, тариф і сповіщення →
        </Link>
      </div>

      <div style={{ ...cardStyle, marginBottom: 20 }}>
        <SalesPipelineSection />
      </div>
    </div>
  );
}
