"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE_COLOR = "#E4E3DF";

type TrendPoint = {
  month: string;
  avg_value: number;
  tender_count: number;
};

export default function TrendsPage() {
  const [categories, setCategories] = useState<string[]>([]);
  const [category, setCategory] = useState("");
  const [trend, setTrend] = useState<TrendPoint[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    loadCategories();
  }, []);

  useEffect(() => {
    if (category) loadTrend(category);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category]);

  async function loadCategories() {
    // get_distinct_categories() рахує по ВСІХ тендерах, а не по довільних
    // перших N без сортування — і сортує за кількістю, щоб найпопулярніші
    // (з реальним розкидом по місяцях) йшли першими в списку.
    const { data } = await supabase.rpc("get_distinct_categories");
    const unique = (data ?? []).map((row: any) => row.category as string);
    setCategories(unique.slice(0, 100));
    if (unique.length > 0) setCategory(unique[0]);
  }

  async function loadTrend(cat: string) {
    setLoading(true);
    const { data, error } = await supabase.rpc("get_category_price_trend", { p_category: cat });
    if (!error) setTrend(data ?? []);
    setLoading(false);
  }

  const formattedTrend = trend.map((t) => ({
    ...t,
    monthLabel: new Date(t.month).toLocaleDateString("uk-UA", { month: "short", year: "2-digit" }),
  }));

  return (
    <div className="page-pad" style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        TenderIntel · динаміка цін
      </div>
      <h1 style={{ fontSize: 32, fontWeight: 500, marginBottom: 8 }}>Динаміка цін по категорії</h1>
      <p style={{ color: MUTED, fontSize: 15, marginBottom: 32, maxWidth: 640 }}>
        Як змінювалась середня очікувана вартість тендерів у обраній категорії по місяцях.
      </p>

      <select
        value={category}
        onChange={(e) => setCategory(e.target.value)}
        style={{
          padding: "10px 14px",
          border: `1px solid ${LINE_COLOR}`,
          borderRadius: 8,
          fontFamily: "'Inter', sans-serif",
          fontSize: 14,
          marginBottom: 40,
          minWidth: 0,
          width: "100%",
          maxWidth: 300,
          boxSizing: "border-box",
        }}
      >
        {categories.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>

      {loading ? (
        <div style={{ color: MUTED }}>Рахую...</div>
      ) : formattedTrend.length < 2 ? (
        <div style={{ color: MUTED }}>Замало даних по цій категорії для графіка (потрібно 2+ місяці з тендерами).</div>
      ) : (
        <div style={{ width: "100%", height: 400 }}>
          <ResponsiveContainer>
            <LineChart data={formattedTrend} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
              <CartesianGrid stroke={LINE_COLOR} vertical={false} />
              <XAxis dataKey="monthLabel" stroke={MUTED} fontSize={12} />
              <YAxis
                stroke={MUTED}
                fontSize={12}
                tickFormatter={(v) => new Intl.NumberFormat("uk-UA", { notation: "compact" }).format(v)}
              />
              <Tooltip
                formatter={(value: any, name: string) =>
                  name === "avg_value" ? [new Intl.NumberFormat("uk-UA").format(value) + " грн", "Сер. вартість"] : [value, "К-сть тендерів"]
                }
                labelStyle={{ color: "#1C1B1A" }}
              />
              <Line type="monotone" dataKey="avg_value" stroke={GREEN} strokeWidth={2} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
