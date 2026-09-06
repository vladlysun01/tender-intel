"use client";

import { useEffect, useState } from "react";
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
};

export default function RadarPage() {
  const [radar, setRadar] = useState<RadarItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadRadar();
  }, []);

  async function loadRadar() {
    setLoading(true);
    const { data, error } = await supabase.rpc("get_recompete_radar", { p_limit: 50 });
    if (!error) setRadar(data ?? []);
    setLoading(false);
  }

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
          {radar.map((r, i) => (
            <div
              key={i}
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
          ))}
        </div>
      )}
    </div>
  );
}
