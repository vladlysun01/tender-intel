"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";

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

export default function SalesTrendsPage() {
  const [methods, setMethods] = useState<string[]>([]);
  const [method, setMethod] = useState("");
  const [trend, setTrend] = useState<{ month: string; avg_value: number; lot_count: number }[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    track("sales_trends_view");
    supabase.rpc("get_distinct_selling_methods").then(({ data }) => {
      const list = (data ?? []).map((r: any) => r.selling_method as string);
      setMethods(list);
      if (list.length > 0) setMethod(list[0]);
    });
  }, []);

  useEffect(() => {
    if (!method) return;
    setLoading(true);
    supabase.rpc("get_sale_method_trend", { p_method: method }).then(({ data }) => {
      setTrend(data ?? []);
      setLoading(false);
    });
  }, [method]);

  return (
    <div className="page-pad" style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Prozorro.Продажі · тренди
      </div>
      <h1 style={{ fontSize: 32, fontWeight: 500, marginBottom: 24 }}>Динаміка цін по типу лота</h1>

      <select
        value={method}
        onChange={(e) => setMethod(e.target.value)}
        style={{
          padding: "10px 14px",
          border: `1px solid ${LINE}`,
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
        {[...methods]
          .sort((a, b) => methodLabel(a).localeCompare(methodLabel(b), "uk"))
          .map((m) => (
            <option key={m} value={m}>{methodLabel(m)}</option>
          ))}
      </select>

      {loading ? (
        <div style={{ color: MUTED }}>Рахую...</div>
      ) : trend.length < 2 ? (
        <div style={{ color: MUTED }}>Замало даних по цьому типу для графіка (потрібно 2+ місяці з лотами).</div>
      ) : (
        <ResponsiveContainer width="100%" height={360}>
          <LineChart data={trend} margin={{ left: 10, right: 20, top: 10 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={LINE} />
            <XAxis
              dataKey="month"
              tick={{ fontSize: 11, fill: MUTED }}
              tickFormatter={(v) => new Date(v).toLocaleDateString("uk-UA", { month: "short", year: "2-digit" })}
            />
            <YAxis tick={{ fontSize: 11, fill: MUTED }} tickFormatter={(v) => new Intl.NumberFormat("uk-UA", { notation: "compact" }).format(v)} />
            <Tooltip
              formatter={(v: number, name: string) => [
                name === "avg_value" ? new Intl.NumberFormat("uk-UA").format(v) + " ₴" : v,
                name === "avg_value" ? "Середня ціна" : "Лотів",
              ]}
              labelFormatter={(v) => new Date(v).toLocaleDateString("uk-UA", { month: "long", year: "numeric" })}
            />
            <Line type="monotone" dataKey="avg_value" stroke={GREEN} strokeWidth={2} dot={{ r: 3 }} />
          </LineChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}
