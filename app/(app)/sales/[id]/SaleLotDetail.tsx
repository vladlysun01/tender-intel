"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

type SaleLot = {
  id: string;
  auction_id: string | null;
  title: string;
  description: string | null;
  selling_method: string | null;
  status: string | null;
  value_amount: number | null;
  currency: string | null;
  seller_name: string | null;
  seller_edrpou: string | null;
  region: string | null;
  locality: string | null;
  street_address: string | null;
  tender_period_end: string | null;
  auction_start: string | null;
  date_published: string | null;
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

function formatDate(d: string | null) {
  if (!d) return "—";
  return new Date(d).toLocaleString("uk-UA", { day: "2-digit", month: "long", year: "numeric" });
}

export default function SaleLotDetail({ id }: { id: string }) {
  const [lot, setLot] = useState<SaleLot | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    track("sale_lot_view", { lotId: id });
    supabase
      .from("sale_lots")
      .select("*")
      .eq("id", id)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) setNotFound(true);
        else setLot(data as SaleLot);
        setLoading(false);
      });
  }, [id]);

  if (loading) return <div style={{ maxWidth: 800, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Завантаження...</div>;
  if (notFound || !lot) return <div style={{ maxWidth: 800, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Лот не знайдено.</div>;

  return (
    <div style={{ maxWidth: 800, margin: "0 auto", padding: "40px 32px" }}>
      <Link href="/sales" style={{ color: MUTED, fontSize: 13.5 }}>← Усі аукціони</Link>

      <div style={{ fontSize: 13, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, margin: "16px 0 8px" }}>
        Prozorro.Продажі{lot.auction_id ? ` · ${lot.auction_id}` : ""}
      </div>
      <h1 style={{ fontSize: 26, fontWeight: 500, marginBottom: 16, lineHeight: 1.35 }}>{lot.title}</h1>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 24 }}>
        <span style={{ background: GREEN, color: "#fff", padding: "5px 14px", borderRadius: 100, fontSize: 13, fontWeight: 600 }}>
          {formatMoney(lot.value_amount, lot.currency)}
        </span>
        {lot.status && (
          <span style={{ background: GRAY_BG, color: MUTED, padding: "5px 14px", borderRadius: 100, fontSize: 13 }}>
            {STATUS_LABELS[lot.status] ?? lot.status}
          </span>
        )}
      </div>

      {lot.description && (
        <p style={{ fontSize: 14.5, lineHeight: 1.7, color: "#1C1B1A", marginBottom: 28 }}>{lot.description}</p>
      )}

      <div style={{ background: GRAY_BG, borderRadius: 14, padding: "20px 24px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 24 }}>
        <div>
          <div style={{ fontSize: 11.5, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>Продавець</div>
          <div style={{ fontSize: 14 }}>{lot.seller_name ?? "—"}</div>
          {lot.seller_edrpou && <div style={{ fontSize: 12.5, color: MUTED }}>ЄДРПОУ {lot.seller_edrpou}</div>}
        </div>
        <div>
          <div style={{ fontSize: 11.5, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>Розташування</div>
          <div style={{ fontSize: 14 }}>{[lot.region, lot.locality].filter(Boolean).join(", ") || "—"}</div>
          {lot.street_address && <div style={{ fontSize: 12.5, color: MUTED }}>{lot.street_address}</div>}
        </div>
        <div>
          <div style={{ fontSize: 11.5, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>Прийом заявок до</div>
          <div style={{ fontSize: 14 }}>{formatDate(lot.tender_period_end)}</div>
        </div>
        <div>
          <div style={{ fontSize: 11.5, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>Початок аукціону</div>
          <div style={{ fontSize: 14 }}>{formatDate(lot.auction_start)}</div>
        </div>
      </div>

      {/* Пряме посилання на конкретний лот на prozorro.sale не вдалось
          надійно перевірити (сайт за Cloudflare, блокує будь-які
          програмні запити навіть на структуру URL) — краще дати
          перевірений загальний пошук з ID, ніж ризикнути з биту URL. */}
      <a
        href={`https://prozorro.sale/auction/?search=${encodeURIComponent(lot.auction_id ?? lot.id)}`}
        target="_blank"
        rel="noopener noreferrer"
        style={{ display: "inline-block", padding: "12px 24px", borderRadius: 100, background: GREEN, color: "#fff", fontSize: 14, fontWeight: 600, textDecoration: "none" }}
      >
        Знайти на Prozorro.Продажі →
      </a>
    </div>
  );
}
