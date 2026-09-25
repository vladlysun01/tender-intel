"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  Cell,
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

type CategoryStat = { category: string; tender_count: number };

// Довгі українські назви категорій (деякі — під сотню символів) ламали
// вертикальну діаграму: рядок заввишки ~30px не вміщав повний підпис,
// і сусідні підписи візуально наїжджали один на одний (знайдено
// користувачем 2026-09-25, живий скріншот). Обрізаємо підпис замість
// того, щоб покладатись на перенос рядка — гарантовано один рядок
// незалежно від довжини оригінальної назви; повна назва лишається в
// tooltip при наведенні.
function truncateLabel(s: string, max = 26): string {
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

export default function TrendsPage() {
  const [categoryStats, setCategoryStats] = useState<CategoryStat[]>([]);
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
    // get_distinct_categories() рахує по ВСІХ тендерах — той самий виклик,
    // що вже живив лише дропдаун, тепер живить ще й діаграму розподілу
    // нижче (2026-09-25, запит користувача — "яка діаграма цікава" —
    // без жодного нового запиту, дані вже завантажені).
    const { data } = await supabase.rpc("get_distinct_categories");
    const rows = ((data ?? []) as CategoryStat[]).slice(0, 100);
    if (rows.length > 0) setCategory(rows[0].category); // найпопулярніша — типова, до сортування
    setCategoryStats([...rows].sort((a, b) => a.category.localeCompare(b.category, "uk"))); // дропдаун — за абеткою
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

  // Найбільша категорія (лідер за кількістю) — контекст для читання
  // діаграми розподілу нижче: скільки саме поточна вибрана категорія
  // важить відносно найбільшої.
  const topCategoryStats = [...categoryStats].sort((a, b) => b.tender_count - a.tender_count).slice(0, 20);
  const totalTenders = categoryStats.reduce((s, c) => s + c.tender_count, 0);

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
        закупівлі (більші або менші лоти того місяця).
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
        {categoryStats.map((c) => (
          <option key={c.category} value={c.category}>
            {c.category} ({c.tender_count.toLocaleString("uk-UA")})
          </option>
        ))}
      </select>

      {loading ? (
        <div style={{ color: MUTED }}>Рахую...</div>
      ) : formattedTrend.length < 2 ? (
        <div style={{ color: MUTED, marginBottom: 48 }}>Замало даних по цій категорії для графіка (потрібно 2+ місяці з тендерами).</div>
      ) : (
        <div style={{ marginBottom: 48 }}>
          <div style={{ fontSize: 13, fontWeight: 500, color: "#1C1B1A", marginBottom: 12 }}>
            Середня вартість лоту, ₴ — {category}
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
        </div>
      )}

      {/* Розподіл за категоріями (запит користувача 2026-09-25: "одну
          діаграму за якимись параметрами", "кількість опублікованих
          тендерів" по місяцях — прибрано, замінено на щось дійсно
          корисне для вибору категорії: де взагалі зосереджений ринок,
          топ-20 з ~100+ категорій, щоб не розтягувати сторінку). */}
      {topCategoryStats.length > 0 && (
        <div>
          <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 4 }}>
            Топ-20 категорій за кількістю тендерів
          </div>
          <div style={{ color: MUTED, fontSize: 13, marginBottom: 16 }}>
            Разом {totalTenders.toLocaleString("uk-UA")} тендерів у базі — де саме зосереджена активність держзакупівель.
            Вибрана категорія підсвічена.
          </div>
          <ResponsiveContainer width="100%" height={Math.max(200, topCategoryStats.length * 34)}>
            <BarChart data={topCategoryStats} layout="vertical" margin={{ left: 10, right: 30, top: 10 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={LINE_COLOR} />
              <XAxis type="number" tick={{ fontSize: 10, fill: MUTED }} tickFormatter={(v) => new Intl.NumberFormat("uk-UA", { notation: "compact" }).format(v)} />
              <YAxis type="category" dataKey="category" tickFormatter={(v) => truncateLabel(v)} tick={{ fontSize: 11.5, fill: "#1C1B1A" }} width={190} />
              <Tooltip formatter={(v: number) => [v.toLocaleString("uk-UA"), "Тендерів"]} labelFormatter={(v) => v} />
              <Bar dataKey="tender_count" radius={[0, 4, 4, 0]}>
                {topCategoryStats.map((c) => (
                  <Cell key={c.category} fill={GREEN} fillOpacity={c.category === category ? 1 : 0.35} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
