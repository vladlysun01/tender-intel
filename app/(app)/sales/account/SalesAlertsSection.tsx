"use client";

/**
 * app/(app)/sales/account/SalesAlertsSection.tsx
 *
 * "В лк в продажах... жодного інструмента" (запит користувача
 * 2026-09-25) — сповіщення за лотами (sale_lot_subscriptions) й стеження
 * за продавцем/учасником (sale_watches), що налаштовуються на /sales,
 * /sales/companies тощо, раніше були видимі ЛИШЕ на /account (тендерний
 * контекст) в загальному списку "Мої сповіщення" — на вкладці "Продажі"
 * ці вже готові фічі були фактично невидимі/недоступні для керування.
 *
 * Самостійна копія логіки (не рефакторинг /account, той самий принцип,
 * що вже застосований для TenderDetailPanel/SaleLotDetailPanel) — той
 * самий /api/account/alerts (він і так уже окремо віддає saleLotAlerts/
 * saleCompanyWatches), лише рендер звужений до продажних типів.
 */

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";

type Alert = { id: string; table: string; icon: string; text: string; freq: string };

export default function SalesAlertsSection() {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [loading, setLoading] = useState(true);
  const [removing, setRemoving] = useState<string | null>(null);

  useEffect(() => {
    load();
  }, []);

  async function load() {
    setLoading(true);
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      setLoading(false);
      return;
    }
    const res = await fetch("/api/account/alerts", { headers: { Authorization: `Bearer ${session.access_token}` } });
    if (res.ok) {
      const body = await res.json();
      const combined: Alert[] = [
        ...(body.saleLotAlerts ?? []).map((a: any) => ({
          id: a.id,
          table: "sale_lot_subscriptions",
          icon: "🏛",
          text: `${a.selling_method ?? "усі типи"} · ${a.region ?? "усі регіони"}`,
          freq: a.frequency,
        })),
        ...(body.saleCompanyWatches ?? []).map((a: any) => ({
          id: a.id,
          table: "sale_watches",
          icon: "🔔",
          text: `Продавець/учасник: ${a.entity_name ?? a.edrpou}`,
          freq: a.frequency,
        })),
      ];
      setAlerts(combined);
    }
    setLoading(false);
  }

  async function remove(table: string, id: string) {
    setRemoving(id);
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      setRemoving(null);
      return;
    }
    await fetch("/api/account/alerts", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ table, id }),
    });
    await load();
    setRemoving(null);
  }

  return (
    <div>
      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        🔔 Мої сповіщення {alerts.length > 0 ? `(${alerts.length})` : ""}
      </div>
      {loading ? (
        <div style={{ color: MUTED, fontSize: 14 }}>Завантаження...</div>
      ) : alerts.length === 0 ? (
        <div style={{ color: MUTED, fontSize: 14 }}>
          Нема активних сповіщень. Внизу списку лотів на /sales є форма "Підписатись за поточними фільтрами" —
          після цього рядок з'явиться тут.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column" }}>
          {alerts.map((a) => (
            <div
              key={`${a.table}-${a.id}`}
              style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, padding: "12px 0", borderBottom: `1px solid ${LINE}` }}
            >
              <div style={{ fontSize: 14 }}>
                <span style={{ marginRight: 8 }}>{a.icon}</span>
                {a.text}
                <span style={{ color: MUTED, fontSize: 12 }}> · {a.freq === "weekly" ? "раз на тиждень" : "миттєво"}</span>
              </div>
              <button
                onClick={() => remove(a.table, a.id)}
                disabled={removing === a.id}
                style={{ background: "none", border: "none", color: MUTED, cursor: "pointer", fontSize: 13, flexShrink: 0 }}
              >
                {removing === a.id ? "..." : "Прибрати"}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
