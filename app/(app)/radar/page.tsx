"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

type RadarItem = {
  buyer_id: string;
  buyer_name: string;
  category: string;
  region: string | null;
  tender_count: number;
  avg_interval_days: number;
  days_since_last: number;
  overdue_ratio: number;
  last_tender_id: string | null;
  total_count: number;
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

export default function RadarPage() {
  const [radar, setRadar] = useState<RadarItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(0);
  const [totalCount, setTotalCount] = useState(0);

  useEffect(() => {
    loadRadar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  async function loadRadar() {
    setLoading(true);
    const { data, error } = await supabase.rpc("get_recompete_radar", {
      p_limit: PAGE_SIZE,
      p_offset: page * PAGE_SIZE,
    });
    if (!error) {
      setRadar(data ?? []);
      setTotalCount(data?.[0]?.total_count ?? 0);
    }
    setLoading(false);
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  return (
    <div className="page-pad" style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        TenderIntel · радар переторгів
      </div>
      <h1 style={{ fontSize: 32, fontWeight: 500, marginBottom: 8 }}>Тендер на переторги</h1>
      <p style={{ color: MUTED, fontSize: 15, marginBottom: 40, maxWidth: 640 }}>
        Пари замовник + категорія, де тендери публікуються регулярно — і термін наступного вже настав чи наближається,
        ще до офіційної публікації.
      </p>

      {loading ? (
        <div style={{ color: MUTED }}>Рахую...</div>
      ) : radar.length === 0 ? (
        <div style={{ color: MUTED }}>Недостатньо повторюваних тендерів для прогнозу.</div>
      ) : (
        <div>
          {radar.map((r, i) => {
            const row = (
              <div
                className="row-collapse"
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 160px 160px 130px",
                  gap: 16,
                  padding: "20px 0",
                  borderBottom: `1px solid ${LINE}`,
                  alignItems: "center",
                }}
              >
                <div>
                  <div style={{ fontWeight: 500, fontSize: 16 }}>{r.buyer_name}</div>
                  <div style={{ color: MUTED, fontSize: 13 }}>
                    {r.category} · {r.region ?? "—"}
                  </div>
                </div>
                <div style={{ fontSize: 13, color: MUTED }}>
                  Було {r.tender_count}× · раз на ~{r.avg_interval_days} дн.
                </div>
                <div style={{ fontSize: 13, color: MUTED }}>{r.days_since_last} дн. тому останній</div>
                <div>
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      padding: "5px 12px",
                      borderRadius: 100,
                      background: r.overdue_ratio >= 1 ? "#FEF2F2" : GRAY_BG,
                      color: r.overdue_ratio >= 1 ? "#991B1B" : "#1C1B1A",
                    }}
                  >
                    {r.overdue_ratio >= 1 ? "Прострочено" : `${Math.round(r.overdue_ratio * 100)}% циклу`}
                  </span>
                </div>
              </div>
            );
            // Prozorro не веде окремої публічної сторінки для прогнозу — лінкуємо
            // на останній реальний тендер цієї пари замовник+категорія в базі,
            // щоб було на що подивитись, а не тільки читати рядок.
            return r.last_tender_id ? (
              <Link key={i} href={`/tenders/${r.last_tender_id}`} style={{ display: "block", textDecoration: "none", color: "inherit" }}>
                {row}
              </Link>
            ) : (
              <div key={i}>{row}</div>
            );
          })}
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
