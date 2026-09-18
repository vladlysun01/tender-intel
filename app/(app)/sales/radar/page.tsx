"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";
const PAGE_SIZE = 30;

const selectStyle: React.CSSProperties = {
  padding: "10px 14px",
  border: `1px solid ${LINE}`,
  borderRadius: 8,
  fontFamily: "'Inter', sans-serif",
  fontSize: 14,
  color: "#1C1B1A",
  background: "white",
};

type RadarItem = {
  lot_id: string;
  title: string;
  selling_method: string | null;
  region: string | null;
  locality: string | null;
  value_amount: number | null;
  currency: string | null;
  status: string | null;
  date_published: string | null;
  previous_lot_id: string;
  previous_value_amount: number | null;
  previous_status: string | null;
  price_change_pct: number | null;
  attempt_number: number | null;
  total_count: number;
};

const STATUS_LABELS: Record<string, string> = {
  active: "Активний",
  "active.tendering": "Приймаються заявки",
  "active.auction": "Аукціон",
  complete: "Завершено",
  cancelled: "Скасовано",
  unsuccessful: "Не відбувся",
};

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

export default function SalesRadarPage() {
  const [radar, setRadar] = useState<RadarItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [totalCount, setTotalCount] = useState(0);

  useEffect(() => {
    track("sales_radar_view", { page });
  }, [page]);

  useEffect(() => {
    setLoading(true);
    supabase
      .rpc("get_sale_recompete_radar", { p_limit: PAGE_SIZE, p_offset: page * PAGE_SIZE })
      .then(({ data, error }) => {
        if (!error) {
          setRadar(data ?? []);
          setTotalCount(data?.[0]?.total_count ?? 0);
        }
        setLoading(false);
      });
  }, [page]);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  return (
    <div className="page-pad" style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Prozorro.Продажі · радар переторгів
      </div>
      <h1 style={{ fontSize: 32, fontWeight: 500, marginBottom: 8 }}>Повторні виставки</h1>
      <p style={{ color: MUTED, fontSize: 15, marginBottom: 40, maxWidth: 640 }}>
        Лоти, які вже виставляли на продаж раніше — не продались чи не здались в оренду з першого разу.
        Зміна ціни між спробами — прямий сигнал, наскільки стартова ціна відповідала реальному попиту.
        {totalCount > 0 && <> Знайдено {totalCount.toLocaleString("uk-UA")}.</>}
      </p>

      {loading ? (
        <div style={{ color: MUTED }}>Рахую...</div>
      ) : radar.length === 0 ? (
        <div style={{ color: MUTED }}>Поки що недостатньо повторних виставків у базі (дані ще синхронізуються).</div>
      ) : (
        <div>
          {radar.map((r) => (
            <Link
              key={r.lot_id}
              href={`/sales/${r.lot_id}`}
              className="row-collapse"
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 160px 160px 130px",
                gap: 16,
                padding: "20px 0",
                borderBottom: `1px solid ${LINE}`,
                alignItems: "center",
                textDecoration: "none",
                color: "inherit",
              }}
            >
              <div>
                <div style={{ fontWeight: 500, fontSize: 15 }}>
                  {r.title.length > 90 ? r.title.slice(0, 90) + "…" : r.title}
                </div>
                <div style={{ color: MUTED, fontSize: 13 }}>
                  {[r.locality, r.region].filter(Boolean).join(", ") || "—"} · спроба №{r.attempt_number ?? "?"}
                </div>
              </div>
              <div style={{ fontSize: 13 }}>
                <div style={{ color: MUTED, fontSize: 11.5 }}>Було</div>
                {formatMoney(r.previous_value_amount, r.currency)}
                <div style={{ color: MUTED, fontSize: 11.5 }}>{STATUS_LABELS[r.previous_status ?? ""] ?? r.previous_status ?? "—"}</div>
              </div>
              <div style={{ fontSize: 13, fontWeight: 600, color: GREEN }}>
                <div style={{ color: MUTED, fontSize: 11.5, fontWeight: 400 }}>Зараз</div>
                {formatMoney(r.value_amount, r.currency)}
              </div>
              <div>
                {r.price_change_pct != null && (
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      padding: "5px 12px",
                      borderRadius: 100,
                      background: r.price_change_pct < 0 ? "#FEF2F2" : "#E3F3E9",
                      color: r.price_change_pct < 0 ? "#991B1B" : GREEN,
                    }}
                  >
                    {r.price_change_pct > 0 ? "+" : ""}
                    {r.price_change_pct}%
                  </span>
                )}
              </div>
            </Link>
          ))}
        </div>
      )}

      {!loading && totalCount > PAGE_SIZE && (
        <div className="pager-wrap">
          <div style={{ color: MUTED, fontSize: 13 }}>
            {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, totalCount)} з {totalCount.toLocaleString("uk-UA")}
          </div>
          <div className="pager-row">
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              style={{ ...selectStyle, cursor: page === 0 ? "default" : "pointer", opacity: page === 0 ? 0.4 : 1 }}
            >
              ← Назад
            </button>
            {Array.from({ length: totalPages }, (_, i) => i)
              .filter((i) => i === 0 || i === totalPages - 1 || Math.abs(i - page) <= 1)
              .map((i, idx, arr) => (
                <span key={i} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  {idx > 0 && arr[idx - 1] !== i - 1 && <span style={{ color: MUTED }}>…</span>}
                  <button
                    onClick={() => setPage(i)}
                    style={{
                      ...selectStyle,
                      cursor: "pointer",
                      minWidth: 40,
                      background: i === page ? GREEN : "white",
                      color: i === page ? "white" : "#1C1B1A",
                      borderColor: i === page ? GREEN : LINE,
                    }}
                  >
                    {i + 1}
                  </button>
                </span>
              ))}
            <button
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
              style={{
                ...selectStyle,
                cursor: page >= totalPages - 1 ? "default" : "pointer",
                opacity: page >= totalPages - 1 ? 0.4 : 1,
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
