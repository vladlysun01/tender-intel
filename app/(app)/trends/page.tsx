"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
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
    const top100 = unique.slice(0, 100);
    if (unique.length > 0) setCategory(unique[0]); // найпопулярніша — типова, до сортування
    setCategories([...top100].sort((a, b) => a.localeCompare(b, "uk"))); // а сам список — за абеткою, щоб було зручно шукати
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
      <p style={{ color: MUTED, fontSize: 15, marginBottom: 16, maxWidth: 640 }}>
        Як змінювалась середня очікувана вартість тендерів у обраній категорії по місяцях.
      </p>
      <div style={{ background: "#F3F3F1", borderRadius: 10, padding: "14px 18px", marginBottom: 32, maxWidth: 640, fontSize: 13, color: MUTED, lineHeight: 1.6 }}>
        <b style={{ color: "#1C1B1A" }}>Як це рахується:</b> для кожного місяця беремо середнє значення поля "очікувана
        вартість" (estimated_value) усіх тендерів цієї категорії, опублікованих того місяця. Це вартість <b>усього лоту</b>
        цілком (наприклад, партії з 500 упаковок паперу за раз), а не ціна за одну штуку/одиницю товару — Prozorro не
        завжди публікує кількість і ціну за одиницю в машинозчитуваному вигляді, тому порахувати "ціну за штуку" по всій
        категорії ще не можемо. Тому стрибки графіка можуть означати як зміну ринкової ціни, так і зміну типового обсягу
        закупівлі (більші або менші лоти того місяця). Нижче — окремо кількість тендерів по місяцях, щоб було видно, чи
        стрибок вартості повʼязаний зі сплеском активності замовників.
      </div>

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
        <>
          <div style={{ fontSize: 13, fontWeight: 500, color: "#1C1B1A", marginBottom: 12 }}>
            Середня вартість лоту, ₴
          </div>
          <div style={{ width: "100%", height: 340 }}>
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
                  formatter={(value: any) => [new Intl.NumberFormat("uk-UA").format(value) + " грн", "Сер. вартість лоту"]}
                  labelStyle={{ color: "#1C1B1A" }}
                />
                <Line type="monotone" dataKey="avg_value" stroke={GREEN} strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div style={{ fontSize: 13, fontWeight: 500, color: "#1C1B1A", margin: "40px 0 12px" }}>
            Кількість опублікованих тендерів
          </div>
          <div style={{ width: "100%", height: 220 }}>
            <ResponsiveContainer>
              <BarChart data={formattedTrend} margin={{ top: 10, right: 20, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={LINE_COLOR} vertical={false} />
                <XAxis dataKey="monthLabel" stroke={MUTED} fontSize={12} />
                <YAxis stroke={MUTED} fontSize={12} allowDecimals={false} />
                <Tooltip formatter={(value: any) => [value, "Тендерів опубліковано"]} labelStyle={{ color: "#1C1B1A" }} />
                <Bar dataKey="tender_count" fill="#3FAE7A" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </div>
  );
}
