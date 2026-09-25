"use client";

/**
 * app/(app)/sales/account/page.tsx
 *
 * "Мій конвеєр лотів" (SalesPipelineSection) переїхав сюди з /account
 * (2026-09-25, запит користувача: "продажі мають бути в вкладці
 * продажів, видали з тендерів") — раніше /account показував ОБИДВА
 * конвеєри одразу незалежно від активної вкладки, бо /account не
 * починається з "/sales" і AppShell завжди трактував це як контекст
 * "Тендери". Тепер "Мій кабінет" у сайдбарі контекстний.
 *
 * Друга правка того ж дня — "в лк в продажах лише конвеєр, жодного
 * інструмента, хоча фічі в нас є, але вони десь потірялись": дайджест
 * (DigestSection — уже повністю generic по типах tender/sale_lot/
 * company, просто ніколи не рендерився поза /account) і сповіщення за
 * лотами/продавцями (SalesAlertsSection — той самий /api/account/alerts,
 * звужений до продажних типів) тепер теж тут.
 *
 * Профіль/тариф/реферали лишаються ЛИШЕ на /account (спільні для обох
 * вкладок, дублювати нема сенсу) — звідси на них просто посилання.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import SalesPipelineSection from "@/app/(app)/account/SalesPipelineSection";
import DigestSection from "@/app/(app)/account/DigestSection";
import SalesAlertsSection from "./SalesAlertsSection";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";

const cardStyle: React.CSSProperties = {
  border: `1px solid ${LINE}`,
  borderRadius: 14,
  padding: "24px 26px",
};

export default function SalesAccountPage() {
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUserId(data.user?.id ?? null));
  }, []);

  return (
    <div className="page-pad" style={{ maxWidth: 1400, margin: "0 auto", padding: "60px 24px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Prozorro.Продажі · мій кабінет
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 12, marginBottom: 24 }}>
        <h1 style={{ fontSize: 32, fontWeight: 500 }}>Мій кабінет</h1>
        <Link href="/account" style={{ fontSize: 13.5, color: MUTED, textDecoration: "none" }}>
          Профіль, тариф і реферали →
        </Link>
      </div>

      <div style={{ ...cardStyle, marginBottom: 20 }}>
        <SalesPipelineSection />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20 }}>
        <div style={cardStyle}>
          {userId && <DigestSection currentUserId={userId} />}
        </div>
        <div style={cardStyle}>
          <SalesAlertsSection />
        </div>
      </div>
    </div>
  );
}
