"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

type Dossier = {
  entity_name: string | null;
  as_seller_lot_count: number;
  as_seller_total_value: number | null;
  as_seller_top_method: string | null;
  as_bidder_bid_count: number;
  as_bidder_win_count: number;
  as_bidder_win_value: number | null;
};

type LotRow = {
  lot_id: string;
  title: string;
  role: "seller" | "bidder";
  selling_method: string | null;
  value_amount: number | null;
  currency: string | null;
  is_winner: boolean | null;
  date_published: string | null;
};

function methodLabel(m: string | null): string {
  if (!m) return "—";
  if (/privatization/i.test(m)) return "Приватизація";
  if (/landrental/i.test(m)) return "Оренда землі";
  if (/lease/i.test(m)) return "Оренда майна";
  if (/railwaycargo/i.test(m)) return "Залізничні вантажі";
  if (/subsoil/i.test(m)) return "Надра";
  if (/sell/i.test(m)) return "Продаж майна";
  return m.replace(/^legacy/i, "").replace(/-.*/, "").replace(/([a-z])([A-Z])/g, "$1 $2").trim() || m;
}

function formatMoney(amount: number | null, currency: string | null = "UAH") {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

export default function EntityDossier({ edrpou }: { edrpou: string }) {
  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [lots, setLots] = useState<LotRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [watchOpen, setWatchOpen] = useState(false);
  const [watchEmail, setWatchEmail] = useState("");
  const [watchFrequency, setWatchFrequency] = useState<"instant" | "weekly">("instant");
  const [watchStatus, setWatchStatus] = useState<"idle" | "saving" | "done" | "error" | "already">("idle");

  useEffect(() => {
    track("sales_entity_view", { edrpou });
    Promise.all([
      supabase.rpc("get_sale_entity_dossier", { p_edrpou: edrpou }).maybeSingle(),
      supabase.rpc("get_sale_entity_lots", { p_edrpou: edrpou, p_limit: 100 }),
    ]).then(([d, l]) => {
      setDossier((d.data as Dossier) ?? null);
      setLots((l.data as LotRow[]) ?? []);
      setLoading(false);
    });
  }, [edrpou]);

  async function submitWatch() {
    if (!watchEmail || !watchEmail.includes("@")) {
      setWatchStatus("error");
      return;
    }
    setWatchStatus("saving");
    const { error } = await supabase.from("sale_watches").insert({
      edrpou,
      entity_name: dossier?.entity_name ?? null,
      email: watchEmail,
      frequency: watchFrequency,
    } as any);
    if (error) {
      setWatchStatus(error.code === "23505" ? "already" : "error");
      return;
    }
    setWatchStatus("done");
  }

  if (loading) return <div style={{ maxWidth: 900, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Завантаження...</div>;
  if (!dossier?.entity_name) return <div style={{ maxWidth: 900, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Даних по цьому ЄДРПОУ не знайдено.</div>;

  return (
    <div style={{ maxWidth: 900, margin: "0 auto", padding: "40px 32px" }}>
      <Link href="/sales/companies" style={{ color: MUTED, fontSize: 13.5 }}>← Усі продавці</Link>

      <div style={{ fontSize: 13, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, margin: "16px 0 8px" }}>
        Prozorro.Продажі · ЄДРПОУ {edrpou}
      </div>
      <h1 style={{ fontSize: 26, fontWeight: 500, marginBottom: 20, lineHeight: 1.35 }}>{dossier.entity_name}</h1>

      <div style={{ background: GRAY_BG, borderRadius: 14, padding: "20px 24px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 20, marginBottom: 24 }}>
        <div>
          <div style={{ fontSize: 11.5, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>Виставлено лотів (продавець)</div>
          <div style={{ fontSize: 20, fontWeight: 500 }}>{dossier.as_seller_lot_count}</div>
        </div>
        <div>
          <div style={{ fontSize: 11.5, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>Загальна вартість</div>
          <div style={{ fontSize: 20, fontWeight: 500 }}>{formatMoney(dossier.as_seller_total_value)}</div>
        </div>
        <div>
          <div style={{ fontSize: 11.5, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>Найчастіший тип</div>
          <div style={{ fontSize: 15 }}>{methodLabel(dossier.as_seller_top_method)}</div>
        </div>
        {dossier.as_bidder_bid_count > 0 && (
          <>
            <div>
              <div style={{ fontSize: 11.5, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>Заявок як учасник</div>
              <div style={{ fontSize: 20, fontWeight: 500 }}>{dossier.as_bidder_bid_count}</div>
            </div>
            <div>
              <div style={{ fontSize: 11.5, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>Перемог</div>
              <div style={{ fontSize: 20, fontWeight: 500, color: GREEN }}>{dossier.as_bidder_win_count}</div>
            </div>
          </>
        )}
      </div>

      <div style={{ marginBottom: 32 }}>
        {watchStatus !== "done" && watchStatus !== "already" ? (
          !watchOpen ? (
            <button
              onClick={() => setWatchOpen(true)}
              style={{ padding: "9px 18px", borderRadius: 100, border: `1px solid ${LINE}`, background: "#fff", fontSize: 13.5, cursor: "pointer" }}
            >
              🔔 Стежити за новими лотами
            </button>
          ) : (
            <div style={{ background: GRAY_BG, borderRadius: 12, padding: "16px 20px", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <input
                type="email"
                placeholder="твій email"
                value={watchEmail}
                onChange={(e) => setWatchEmail(e.target.value)}
                style={{ flex: 1, minWidth: 200, padding: "10px 14px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14 }}
              />
              <select value={watchFrequency} onChange={(e) => setWatchFrequency(e.target.value as any)} style={{ padding: "10px 14px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14 }}>
                <option value="instant">Миттєво</option>
                <option value="weekly">Тижневий дайджест</option>
              </select>
              <button onClick={submitWatch} disabled={watchStatus === "saving"} style={{ background: GREEN, color: "#fff", border: "none", padding: "10px 20px", borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: "pointer" }}>
                {watchStatus === "saving" ? "..." : "Підтвердити"}
              </button>
              {watchStatus === "error" && <span style={{ color: "#991B1B", fontSize: 13 }}>Перевір email і спробуй ще раз</span>}
            </div>
          )
        ) : (
          <span style={{ color: GREEN, fontSize: 13.5 }}>🔔 Стежиш за цим ЄДРПОУ</span>
        )}
      </div>

      <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
        Останні лоти ({lots.length})
      </div>
      <div style={{ border: `1px solid ${LINE}`, borderRadius: 12, overflow: "hidden" }}>
        {lots.map((l, i) => (
          <Link
            key={i}
            href={`/sales/${l.lot_id}`}
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "12px 16px",
              borderTop: i > 0 ? `1px solid ${LINE}` : undefined,
              textDecoration: "none",
              color: "inherit",
              background: l.is_winner ? "#E3F3E9" : undefined,
            }}
          >
            <div>
              <div style={{ fontSize: 13.5 }}>
                {l.is_winner && "🏆 "}
                {l.title.length > 70 ? l.title.slice(0, 70) + "…" : l.title}
              </div>
              <div style={{ fontSize: 11.5, color: MUTED }}>
                {l.role === "seller" ? "продавець" : "учасник"} · {methodLabel(l.selling_method)}
              </div>
            </div>
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>{formatMoney(l.value_amount, l.currency)}</div>
          </Link>
        ))}
      </div>
    </div>
  );
}
