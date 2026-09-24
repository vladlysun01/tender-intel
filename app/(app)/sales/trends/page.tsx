"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";
import { ResponsiveContainer, LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell } from "recharts";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

// Категорії тепер рахуються в SQL (sale_method_category(), 2026-09-25) —
// раніше клієнт сам групував 50 сирих технічних кодів Prozorro в лейбли,
// але дропдаун показував їх НЕ дедуплікованими (той самий лейбл ×6-12
// разів — реальний баг, знайдений користувачем). Джерело правди тепер
// одне: SQL повертає вже згруповану категорію, тут лишається лише мапа
// на українську назву.
const CATEGORY_LABELS: Record<string, string> = {
  lease: "Оренда майна",
  sell: "Продаж майна",
  landArrested: "Арештовані земельні ділянки",
  landRental: "Оренда землі",
  privatization: "Приватизація",
  bankruptcy: "Банкрутство",
  railwayCargo: "Залізничні вантажі",
  alienation: "Відчуження майна",
  nonperformingLoans: "Непрацюючі кредити",
  subsoil: "Надра",
  armaProperty: "Майно АРМА",
  sanctionedAssets: "Санкційні активи",
  other: "Інше",
};

function methodLabel(m: string | null): string {
  if (!m) return "—";
  return CATEGORY_LABELS[m] ?? m;
}

type MethodStat = { selling_method: string; lot_count: number };

export default function SalesTrendsPage() {
  const [methodStats, setMethodStats] = useState<MethodStat[]>([]);
  const [method, setMethod] = useState("");
  const [trend, setTrend] = useState<{ month: string; avg_value: number; lot_count: number }[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    track("sales_trends_view");
    supabase.rpc("get_distinct_selling_methods").then(({ data }) => {
      const list = (data ?? []) as MethodStat[];
      setMethodStats(list);
      if (list.length > 0) setMethod(list[0].selling_method);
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

  const totalLots = methodStats.reduce((s, m) => s + m.lot_count, 0);

  return (
    <div className="page-pad" style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Prozorro.Продажі · тренди
      </div>
      <h1 style={{ fontSize: 32, fontWeight: 500, marginBottom: 12 }}>Динаміка цін по типу лота</h1>

      {/* Пояснення методики — запит користувача 2026-09-25: "не зрозуміло,
          як рахується". Чесно про те, ЩО саме тут показано (стартова
          вартість на момент виставлення, не фінальна ціна продажу). */}
      <div style={{ background: GRAY_BG, borderRadius: 10, padding: "14px 18px", marginBottom: 32, fontSize: 13, color: MUTED, lineHeight: 1.6, maxWidth: 720 }}>
        <b style={{ color: "#1C1B1A" }}>Як рахується:</b> середня <b style={{ color: "#1C1B1A" }}>стартова (очікувана)</b> вартість лотів,
        згрупована по місяцю публікації — не фінальна ціна за результатами аукціону (її Prozorro.Продажі не публікує
        окремим полем). Різкі стрибки на графіку часто пояснюються малою кількістю лотів у тому місяці — дивись
        стовпчики "лотів" нижче для контексту.
      </div>

      <select
        value={method}
        onChange={(e) => setMethod(e.target.value)}
        style={{
          padding: "10px 14px",
          border: `1px solid ${LINE}`,
          borderRadius: 8,
          fontFamily: "'Inter', sans-serif",
          fontSize: 14,
          marginBottom: 32,
          minWidth: 0,
          width: "100%",
          maxWidth: 320,
          boxSizing: "border-box",
        }}
      >
        {methodStats.map((m) => (
          <option key={m.selling_method} value={m.selling_method}>
            {methodLabel(m.selling_method)} ({m.lot_count.toLocaleString("uk-UA")})
          </option>
        ))}
      </select>

      {loading ? (
        <div style={{ color: MUTED }}>Рахую...</div>
      ) : trend.length < 2 ? (
        <div style={{ color: MUTED, marginBottom: 40 }}>Замало даних по цьому типу для графіка (потрібно 2+ місяці з лотами).</div>
      ) : (
        <div style={{ marginBottom: 48 }}>
          <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
            Середня стартова ціна — {methodLabel(method)}
          </div>
          <ResponsiveContainer width="100%" height={320}>
            <LineChart data={trend} margin={{ left: 10, right: 20, top: 10 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={LINE} />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 11, fill: MUTED }}
                tickFormatter={(v) => new Date(v).toLocaleDateString("uk-UA", { month: "short", year: "2-digit" })}
              />
              <YAxis tick={{ fontSize: 11, fill: MUTED }} tickFormatter={(v) => new Intl.NumberFormat("uk-UA", { notation: "compact" }).format(v)} />
              <Tooltip
                formatter={(v: number) => [new Intl.NumberFormat("uk-UA").format(v) + " ₴", "Середня ціна"]}
                labelFormatter={(v) => new Date(v).toLocaleDateString("uk-UA", { month: "long", year: "numeric" })}
              />
              <Line type="monotone" dataKey="avg_value" stroke={GREEN} strokeWidth={2} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>

          {/* Другий графік — контекст для першого: скільки саме лотів
              стоїть за кожним місяцем (запит користувача — "додати
              декілька графіків... трішки корисної інформації"). */}
          <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, margin: "32px 0 12px" }}>
            Кількість лотів на місяць
          </div>
          <ResponsiveContainer width="100%" height={140}>
            <BarChart data={trend} margin={{ left: 10, right: 20, top: 10 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={LINE} />
              <XAxis dataKey="month" tick={{ fontSize: 10, fill: MUTED }} tickFormatter={(v) => new Date(v).toLocaleDateString("uk-UA", { month: "short", year: "2-digit" })} />
              <YAxis tick={{ fontSize: 10, fill: MUTED }} width={30} />
              <Tooltip
                formatter={(v: number) => [v, "Лотів"]}
                labelFormatter={(v) => new Date(v).toLocaleDateString("uk-UA", { month: "long", year: "numeric" })}
              />
              <Bar dataKey="lot_count" radius={[4, 4, 0, 0]} fill={GREEN} fillOpacity={0.5} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Загальний огляд — розподіл усіх лотів за категоріями, дані вже
          завантажені для дропдауна вище, окремого запиту не треба. */}
      {methodStats.length > 0 && (
        <div>
          <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 4 }}>
            Розподіл усіх лотів за типом
          </div>
          <div style={{ color: MUTED, fontSize: 13, marginBottom: 16 }}>
            Разом {totalLots.toLocaleString("uk-UA")} лотів у базі — де саме зосереджений ринок.
          </div>
          <ResponsiveContainer width="100%" height={Math.max(200, methodStats.length * 32)}>
            <BarChart data={methodStats} layout="vertical" margin={{ left: 10, right: 30, top: 10 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={LINE} />
              <XAxis type="number" tick={{ fontSize: 10, fill: MUTED }} tickFormatter={(v) => new Intl.NumberFormat("uk-UA", { notation: "compact" }).format(v)} />
              <YAxis
                type="category"
                dataKey="selling_method"
                tickFormatter={(v) => methodLabel(v)}
                tick={{ fontSize: 12, fill: "#1C1B1A" }}
                width={190}
              />
              <Tooltip formatter={(v: number) => [v.toLocaleString("uk-UA"), "Лотів"]} labelFormatter={(v) => methodLabel(v as string)} />
              <Bar dataKey="lot_count" radius={[0, 4, 4, 0]}>
                {methodStats.map((m, i) => (
                  <Cell key={m.selling_method} fill={GREEN} fillOpacity={m.selling_method === method ? 1 : 0.35} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
