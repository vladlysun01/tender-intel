"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

type Plan = {
  id: string;
  title: string;
  category: string | null;
  budget: number | null;
  currency: string | null;
  planned_date: string | null;
  buyers: { name: string; region: string | null } | null;
};

const PAGE_SIZE = 50;

const selectStyle: React.CSSProperties = {
  padding: "10px 14px",
  border: `1px solid ${LINE}`,
  borderRadius: 8,
  fontFamily: "'Inter', sans-serif",
  fontSize: 14,
  color: "#1C1B1A",
  background: "white",
};

export default function PlansPage() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [totalCount, setTotalCount] = useState(0);

  useEffect(() => {
    loadPlans();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  async function loadPlans() {
    setLoading(true);
    const from = page * PAGE_SIZE;
    const { data, count } = await supabase
      .from("procurement_plans")
      .select("id, title, category, budget, currency, planned_date, buyers(name, region)", { count: "exact" })
      .order("date_published", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    setPlans((data as any) ?? []);
    if (count != null) setTotalCount(count);
    setLoading(false);
  }

  return (
    <div className="page-pad" style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        TenderIntel · плани закупівель
      </div>
      <h1 style={{ fontSize: 32, fontWeight: 500, marginBottom: 8 }}>Заплановані закупівлі</h1>
      <p style={{ color: MUTED, fontSize: 15, marginBottom: 40, maxWidth: 640 }}>
        Наміри замовників ще до офіційної публікації тендеру — можливість побачити можливість раніше за конкурентів.
      </p>

      {loading ? (
        <div style={{ color: MUTED }}>Завантаження...</div>
      ) : plans.length === 0 ? (
        <div style={{ color: MUTED }}>
          Планів ще немає в базі. Запусти <code>npm run sync-plans</code>, щоб підтягнути дані з Prozorro.
        </div>
      ) : (
        <div>
          {plans.map((p) => (
            <div
              key={p.id}
              className="row-collapse"
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 160px 160px",
                gap: 16,
                padding: "20px 0",
                borderBottom: `1px solid ${LINE}`,
                alignItems: "center",
              }}
            >
              <div>
                <div style={{ fontWeight: 500, fontSize: 16 }}>{p.title}</div>
                <div style={{ color: MUTED, fontSize: 13 }}>
                  {p.buyers?.name ?? "Невідомий замовник"} · {p.buyers?.region ?? "—"}
                  {p.category ? ` · ${p.category}` : ""}
                </div>
              </div>
              <div style={{ fontWeight: 500 }}>{formatMoney(p.budget, p.currency)}</div>
              <div style={{ fontSize: 13, color: MUTED }}>
                {p.planned_date ? new Date(p.planned_date).toLocaleDateString("uk-UA") : "дата не вказана"}
              </div>
            </div>
          ))}
        </div>
      )}

      {!loading && totalCount > PAGE_SIZE && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "24px 0", flexWrap: "wrap", gap: 12 }}>
          <div style={{ color: MUTED, fontSize: 13 }}>
            {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, totalCount)} з {totalCount.toLocaleString("uk-UA")}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              style={{ ...selectStyle, cursor: page === 0 ? "default" : "pointer", opacity: page === 0 ? 0.4 : 1 }}
            >
              ← Назад
            </button>
            <button
              onClick={() => setPage((p) => p + 1)}
              disabled={(page + 1) * PAGE_SIZE >= totalCount}
              style={{
                ...selectStyle,
                cursor: (page + 1) * PAGE_SIZE >= totalCount ? "default" : "pointer",
                opacity: (page + 1) * PAGE_SIZE >= totalCount ? 0.4 : 1,
              }}
            >
              Далі →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
