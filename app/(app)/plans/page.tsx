"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

type Plan = {
  id: string;
  title: string;
  category: string | null;
  cpv_code: string | null;
  budget: number | null;
  currency: string | null;
  planned_date: string | null;
  buyers: { name: string; region: string | null; edrpou: string | null } | null;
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
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    loadPlans();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  async function loadPlans() {
    setLoading(true);
    const from = page * PAGE_SIZE;
    // Баг, знайдений користувачем 2026-09-18: сторінка сортувала за
    // date_published (коли ЗАПИС ПРО ПЛАН з'явився в Prozorro), а не за
    // planned_date (коли замовник ЗБИРАЄТЬСЯ проводити закупівлю) і взагалі
    // не фільтрувала прострочені — тож відкривши сторінку сьогодні (18.09)
    // можна було побачити плани з orientовною датою 01.09, яка вже минула.
    // Фільтруємо "ще не минулі" (>= сьогодні) або без дати взагалі (сам
    // Prozorro не завжди публікує planned_date — таке лишаємо, бо не можемо
    // судити, минуло воно чи ні) і сортуємо за planned_date зростаюче —
    // найближчі заплановані закупівлі йдуть першими, це й є сенс сторінки
    // "побачити намір ЩЕ ДО офіційної публікації тендеру".
    const todayISO = new Date().toISOString().slice(0, 10);
    const { data, count } = await supabase
      .from("procurement_plans")
      // count: "estimated" (2026-09-25) — той самий клас timeout-ризику,
      // знайдений і виправлений по всьому застосунку того ж дня.
      .select("id, title, category, cpv_code, budget, currency, planned_date, buyers(name, region, edrpou)", { count: "estimated" })
      .or(`planned_date.gte.${todayISO},planned_date.is.null`)
      .order("planned_date", { ascending: true, nullsFirst: false })
      .range(from, from + PAGE_SIZE - 1);
    setPlans((data as any) ?? []);
    if (count != null) setTotalCount(count);
    setLoading(false);
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  return (
    <div className="page-pad" style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        TenderIntel · плани закупівель
      </div>
      <h1 style={{ fontSize: 32, fontWeight: 500, marginBottom: 8 }}>Заплановані закупівлі</h1>
      <p style={{ color: MUTED, fontSize: 15, marginBottom: 40, maxWidth: 640 }}>
        Наміри замовників ще до офіційної публікації тендеру — можливість побачити можливість раніше за конкурентів.
        Це ще не сам тендер (у Prozorro в нього немає окремої публічної сторінки) — але натисни на рядок, щоб побачити
        деталі й перевірити замовника.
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
            <div key={p.id} style={{ borderBottom: `1px solid ${LINE}` }}>
              <div
                onClick={() => setExpandedId(expandedId === p.id ? null : p.id)}
                className="row-collapse"
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 160px 160px",
                  gap: 16,
                  padding: "20px 0",
                  alignItems: "center",
                  cursor: "pointer",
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
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 13, color: MUTED }}>
                    {p.planned_date ? new Date(p.planned_date).toLocaleDateString("uk-UA") : "дата не вказана"}
                  </span>
                  <span style={{ color: MUTED, fontSize: 12 }}>{expandedId === p.id ? "▲" : "▼"}</span>
                </div>
              </div>

              {expandedId === p.id && (
                <div style={{ background: GRAY_BG, borderRadius: 12, padding: "20px 24px", marginBottom: 20, fontSize: 13.5 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 16, marginBottom: 16 }}>
                    <div>
                      <div style={{ color: MUTED, fontSize: 12, textTransform: "uppercase", marginBottom: 4 }}>Замовник</div>
                      <div>{p.buyers?.name ?? "—"}</div>
                    </div>
                    <div>
                      <div style={{ color: MUTED, fontSize: 12, textTransform: "uppercase", marginBottom: 4 }}>ЄДРПОУ</div>
                      <div>{p.buyers?.edrpou ?? "—"}</div>
                    </div>
                    <div>
                      <div style={{ color: MUTED, fontSize: 12, textTransform: "uppercase", marginBottom: 4 }}>Код CPV</div>
                      <div>{p.cpv_code ?? "—"}</div>
                    </div>
                    <div>
                      <div style={{ color: MUTED, fontSize: 12, textTransform: "uppercase", marginBottom: 4 }}>Орієнтовна дата</div>
                      <div>{p.planned_date ? new Date(p.planned_date).toLocaleDateString("uk-UA") : "не вказана"}</div>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                    {p.buyers?.edrpou && (
                      <a
                        href={`https://opendatabot.ua/c/${p.buyers.edrpou}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          padding: "8px 16px",
                          border: `1px solid ${LINE}`,
                          borderRadius: 100,
                          color: GREEN,
                          fontSize: 13,
                          fontWeight: 500,
                          textDecoration: "none",
                          background: "white",
                        }}
                      >
                        Дані про замовника (opendatabot) ↗
                      </a>
                    )}
                    {p.buyers?.edrpou && (
                      <a
                        href={`https://prozorro.gov.ua/tender/search?edrpou=${p.buyers.edrpou}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          padding: "8px 16px",
                          border: `1px solid ${LINE}`,
                          borderRadius: 100,
                          color: GREEN,
                          fontSize: 13,
                          fontWeight: 500,
                          textDecoration: "none",
                          background: "white",
                        }}
                      >
                        Усі тендери цього замовника (Prozorro) ↗
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {!loading && totalCount > PAGE_SIZE && (
        <div className="pager-wrap">
          <div style={{ color: MUTED, fontSize: 13 }}>
            {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, totalCount)} з {totalCount.toLocaleString("uk-UA")}
          </div>
          <div className="pager-row" style={{ alignItems: "center" }}>
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              style={{ ...selectStyle, cursor: page === 0 ? "default" : "pointer", opacity: page === 0 ? 0.4 : 1 }}
            >
              ← Назад
            </button>

            {(() => {
              const pageButtonStyle = (isActive: boolean): React.CSSProperties => ({
                width: 36,
                height: 36,
                flexShrink: 0,
                borderRadius: 8,
                border: `1px solid ${isActive ? GREEN : LINE}`,
                background: isActive ? GREEN : "white",
                color: isActive ? "white" : "#1C1B1A",
                fontSize: 13,
                fontWeight: 500,
                cursor: "pointer",
              });
              const pageNumbers: (number | "...")[] = [];
              for (let i = 0; i < totalPages; i++) {
                if (i === 0 || i === totalPages - 1 || Math.abs(i - page) <= 2) {
                  pageNumbers.push(i);
                } else if (pageNumbers[pageNumbers.length - 1] !== "...") {
                  pageNumbers.push("...");
                }
              }
              return pageNumbers.map((p, idx) =>
                p === "..." ? (
                  <span key={`ellipsis-${idx}`} style={{ color: MUTED, padding: "0 4px" }}>
                    …
                  </span>
                ) : (
                  <button key={p} onClick={() => setPage(p)} style={pageButtonStyle(p === page)}>
                    {p + 1}
                  </button>
                )
              );
            })()}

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
