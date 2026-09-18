"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";

export default function SaleSellersPage() {
  const [sellers, setSellers] = useState<{ seller_edrpou: string; seller_name: string; lot_count: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  useEffect(() => {
    track("sales_companies_view");
    supabase.rpc("get_distinct_sale_sellers", { p_limit: 300 }).then(({ data }) => {
      setSellers(data ?? []);
      setLoading(false);
    });
  }, []);

  const visible = sellers.filter((s) => s.seller_name?.toLowerCase().includes(search.toLowerCase()));

  return (
    <div className="page-pad" style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Prozorro.Продажі · продавці
      </div>
      <h1 style={{ fontSize: 32, fontWeight: 500, marginBottom: 8 }}>Топ продавців за кількістю лотів</h1>
      <p style={{ color: MUTED, fontSize: 15, marginBottom: 32, maxWidth: 640 }}>
        Держоргани, банки-ліквідатори, комунальні підприємства — хто найбільше виставляє майна на продаж і в оренду.
      </p>

      <input
        placeholder="Пошук за назвою…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        style={{ padding: "10px 14px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14, marginBottom: 24, width: "100%", maxWidth: 400, boxSizing: "border-box" }}
      />

      {loading ? (
        <div style={{ color: MUTED }}>Завантаження...</div>
      ) : (
        <div>
          {visible.map((s) => (
            <Link
              key={s.seller_edrpou}
              href={`/sales/companies/${s.seller_edrpou}`}
              className="row-collapse"
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 140px",
                gap: 16,
                padding: "18px 0",
                borderBottom: `1px solid ${LINE}`,
                alignItems: "center",
                textDecoration: "none",
                color: "inherit",
              }}
            >
              <div>
                <div style={{ fontWeight: 500, fontSize: 15 }}>{s.seller_name}</div>
                <div style={{ color: MUTED, fontSize: 13 }}>ЄДРПОУ {s.seller_edrpou}</div>
              </div>
              <div style={{ fontSize: 14, textAlign: "right" }}>{s.lot_count.toLocaleString("uk-UA")} лотів</div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
