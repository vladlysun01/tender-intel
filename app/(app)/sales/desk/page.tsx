"use client";

/**
 * app/(app)/sales/desk/page.tsx
 *
 * "Деск" для Продажів — перейменовано з /sales/account (2026-09-25,
 * запит користувача: "цей лк де конвеєр давай переіменуємо в деск").
 * Профіль/тариф/команда/реферали лишаються на спільному /account —
 * звідси на них просто посилання.
 *
 * Порядок блоків — той самий принцип, що на тендерному /desk: конвеєр
 * на всю ширину → рядок [Збережені лоти, Критерії пошуку] (чернеток
 * для Продажів немає — див. коментар в SalesSearchCriteriaSection) →
 * рядок [Мої сповіщення, Тижневий дайджест].
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import SalesPipelineSection from "@/app/(app)/account/SalesPipelineSection";
import DigestSection from "@/app/(app)/account/DigestSection";
import SalesAlertsSection from "./SalesAlertsSection";
import SalesSearchCriteriaSection from "./SalesSearchCriteriaSection";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";

const cardStyle: React.CSSProperties = {
  border: `1px solid ${LINE}`,
  borderRadius: 14,
  padding: "24px 26px",
};

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

export default function SalesDeskPage() {
  const [userId, setUserId] = useState<string | null>(null);
  const [savedLots, setSavedLots] = useState<any[]>([]);
  const [savedLoading, setSavedLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUserId(data.user?.id ?? null));
    loadSaved();
  }, []);

  async function loadSaved() {
    setSavedLoading(true);
    const { data } = await supabase
      .from("saved_lots")
      .select("lot_id, created_at, sale_lots(id, title, value_amount, currency, region)")
      .order("created_at", { ascending: false });
    setSavedLots(data ?? []);
    setSavedLoading(false);
  }

  async function removeSaved(lotId: string) {
    setSavedLots((prev) => prev.filter((s) => s.lot_id !== lotId));
    await supabase.from("saved_lots").delete().eq("lot_id", lotId);
  }

  return (
    <div className="page-pad" style={{ maxWidth: 1400, margin: "0 auto", padding: "60px 24px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Prozorro.Продажі · деск
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 12, marginBottom: 24 }}>
        <h1 style={{ fontSize: 32, fontWeight: 500 }}>Мій деск</h1>
        <Link href="/account" style={{ fontSize: 13.5, color: MUTED, textDecoration: "none" }}>
          Профіль, тариф і команда →
        </Link>
      </div>

      <div style={{ ...cardStyle, marginBottom: 20 }}>
        <SalesPipelineSection />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20, marginBottom: 20 }}>
        <div style={cardStyle}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
            ★ Збережені лоти {savedLots.length > 0 ? `(${savedLots.length})` : ""}
          </div>
          {savedLoading ? (
            <div style={{ color: MUTED, fontSize: 14 }}>Завантаження...</div>
          ) : savedLots.length === 0 ? (
            <div style={{ color: MUTED, fontSize: 14 }}>
              Немає збережених лотів. Натисни ★ біля будь-якого лота на{" "}
              <Link href="/sales" style={{ color: GREEN }}>списку лотів</Link>, щоб зберегти.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", maxHeight: 420, overflowY: "auto" }}>
              {savedLots.map((s: any) => {
                const l = s.sale_lots;
                if (!l) return null;
                return (
                  <div key={s.lot_id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, padding: "14px 0", borderBottom: `1px solid ${LINE}` }}>
                    <Link href={`/sales/${l.id}`} style={{ color: "#1C1B1A", textDecoration: "none", flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 500, fontSize: 15 }}>{l.title}</div>
                      <div style={{ color: MUTED, fontSize: 13 }}>
                        {l.region ?? "—"} · {formatMoney(l.value_amount, l.currency)}
                      </div>
                    </Link>
                    <button onClick={() => removeSaved(l.id)} style={{ background: "none", border: "none", color: MUTED, cursor: "pointer", fontSize: 13, flexShrink: 0 }}>
                      Прибрати
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div style={cardStyle}>
          {userId && <SalesSearchCriteriaSection currentUserId={userId} />}
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20 }}>
        <div style={cardStyle}>
          <SalesAlertsSection />
        </div>
        <div style={cardStyle}>
          {userId && <DigestSection currentUserId={userId} />}
        </div>
      </div>
    </div>
  );
}
