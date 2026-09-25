"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

function fmt(n: number) {
  return new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 }).format(n);
}

const inputStyle: React.CSSProperties = {
  padding: "10px 14px",
  border: `1px solid ${LINE}`,
  borderRadius: 8,
  fontFamily: "'Inter', sans-serif",
  fontSize: 14,
  width: "100%",
  boxSizing: "border-box",
};

const labelStyle: React.CSSProperties = { fontSize: 13, color: MUTED, marginBottom: 6, display: "block" };

type CostItem = { id: string; label: string; amount: string };

function newCostItem(): CostItem {
  return { id: Math.random().toString(36).slice(2), label: "", amount: "" };
}

// Калькулятор ROI оренди — для лотів "оренда майна"/"оренда землі" на
// Prozorro.Продажі. На відміну від тендерного калькулятора (де "прибуток"
// = сума ставки мінус витрати на її виконання), тут ставка — це ВИТРАТА
// (орендна плата), а прибуток залежить від того, скільки орендар планує
// заробити на самому об'єкті (суборенда, власний бізнес) — це ми знати не
// можемо, тому свідомо просимо користувача ввести власну оцінку доходу,
// а не вдаємо, що порахували її самі.
function SalesCalculatorContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  // Прийшли з картки конвеєра лотів (SaleLotDetailPanel, 2026-09-25) —
  // результат зберігається назад на цей рядок saved_lots, картка одразу
  // отримує бейдж "💰 можлива дохідність".
  const pipelineItemId = searchParams.get("pipelineItemId");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const [annualRent, setAnnualRent] = useState("");
  const [prefilledFrom, setPrefilledFrom] = useState<string | null>(null);
  const [expectedRevenue, setExpectedRevenue] = useState("");
  const [costItems, setCostItems] = useState<CostItem[]>([newCostItem()]);
  const [upfrontInvestment, setUpfrontInvestment] = useState("");

  useEffect(() => {
    const rent = searchParams.get("rent");
    const title = searchParams.get("title");
    if (rent) {
      setAnnualRent(rent);
      setPrefilledFrom(title ? decodeURIComponent(title) : "лота");
    }
  }, [searchParams]);

  const rent = Number(annualRent) || 0;
  const revenue = Number(expectedRevenue) || 0;
  const costs = costItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const upfront = Number(upfrontInvestment) || 0;

  const totalOutlay = rent + costs;
  const netAnnualProfit = revenue - totalOutlay;
  const yieldPct = totalOutlay > 0 ? (netAnnualProfit / totalOutlay) * 100 : 0;
  const paybackMonths = upfront > 0 && netAnnualProfit > 0 ? upfront / (netAnnualProfit / 12) : null;

  async function saveToPipeline() {
    if (!pipelineItemId) return;
    setSaveStatus("saving");
    const { error } = await supabase
      .from("saved_lots")
      .update({ calculated_profit: netAnnualProfit, calculated_margin_pct: yieldPct, calculated_at: new Date().toISOString() })
      .eq("id", pipelineItemId);
    if (error) {
      setSaveStatus("error");
      return;
    }
    setSaveStatus("saved");
    setTimeout(() => router.push("/account#sales-pipeline"), 900);
  }

  function updateCostItem(id: string, field: "label" | "amount", value: string) {
    setCostItems((prev) => prev.map((item) => (item.id === id ? { ...item, [field]: value } : item)));
  }
  function addCostItem() {
    setCostItems((prev) => [...prev, newCostItem()]);
  }
  function removeCostItem(id: string) {
    setCostItems((prev) => (prev.length > 1 ? prev.filter((item) => item.id !== id) : prev));
  }

  return (
    <div className="page-pad" style={{ maxWidth: 820, margin: "0 auto", padding: "60px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Prozorro.Продажі · калькулятор
      </div>
      <h1 style={{ fontSize: 32, fontWeight: 500, marginBottom: 8 }}>Калькулятор ROI оренди</h1>
      <p style={{ color: MUTED, fontSize: 15, marginBottom: prefilledFrom ? 12 : 40, maxWidth: 560 }}>
        Для лотів оренди майна чи землі: орендна плата — це витрата, а не дохід. Дохід від об'єкта (суборенда,
        власний бізнес) можеш оцінити тільки ти — тому вводь свою оцінку, калькулятор порахує решту.
      </p>
      {prefilledFrom && (
        <div style={{ background: GRAY_BG, borderRadius: 8, padding: "10px 14px", fontSize: 13, color: MUTED, marginBottom: 28 }}>
          Орендна ставка підставлена з "{prefilledFrom}" — зміни будь-яке поле нижче.
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 20, marginBottom: 28 }}>
        <div>
          <label style={labelStyle}>Орендна плата (₴/рік)</label>
          <input style={inputStyle} value={annualRent} onChange={(e) => setAnnualRent(e.target.value)} placeholder="0" />
        </div>
        <div>
          <label style={labelStyle}>Очікуваний дохід від об'єкта (₴/рік)</label>
          <input style={inputStyle} value={expectedRevenue} onChange={(e) => setExpectedRevenue(e.target.value)} placeholder="0" />
        </div>
      </div>

      <div style={{ marginBottom: 28 }}>
        <label style={labelStyle}>Додаткові річні витрати — комунальні, ремонт, страхування, обслуговування</label>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {costItems.map((item) => (
            <div key={item.id} className="cost-row" style={{ display: "flex", gap: 8 }}>
              <input
                style={{ ...inputStyle, flex: 2 }}
                value={item.label}
                onChange={(e) => updateCostItem(item.id, "label", e.target.value)}
                placeholder="напр. комунальні, охорона"
              />
              <input
                style={{ ...inputStyle, flex: 1 }}
                value={item.amount}
                onChange={(e) => updateCostItem(item.id, "amount", e.target.value)}
                placeholder="0 ₴/рік"
              />
              <button
                onClick={() => removeCostItem(item.id)}
                disabled={costItems.length === 1}
                style={{ border: "none", background: "none", color: costItems.length === 1 ? LINE : MUTED, cursor: costItems.length === 1 ? "default" : "pointer", fontSize: 18, padding: "0 8px" }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
        <button
          onClick={addCostItem}
          style={{ marginTop: 10, background: "none", border: `1px dashed ${LINE}`, borderRadius: 8, padding: "8px 14px", fontSize: 13, color: GREEN, cursor: "pointer" }}
        >
          + Додати статтю витрат
        </button>
      </div>

      <div style={{ marginBottom: 40 }}>
        <label style={labelStyle}>Одноразові вкладення на старті (ремонт, облаштування) — для розрахунку окупності</label>
        <input style={inputStyle} value={upfrontInvestment} onChange={(e) => setUpfrontInvestment(e.target.value)} placeholder="0 ₴" />
      </div>

      <div style={{ background: GRAY_BG, borderRadius: 12, padding: "32px 28px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 20, flexWrap: "wrap", gap: 20 }}>
          <div>
            <div style={{ fontSize: 13, color: MUTED, textTransform: "uppercase", marginBottom: 6 }}>Чистий прибуток на рік</div>
            <div style={{ fontWeight: 100, fontSize: 44, color: netAnnualProfit >= 0 ? GREEN : "#991B1B" }}>
              {fmt(netAnnualProfit)} ₴
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 13, color: MUTED, textTransform: "uppercase", marginBottom: 6 }}>Дохідність</div>
            <div style={{ fontWeight: 100, fontSize: 44 }}>{yieldPct.toFixed(1)}%</div>
          </div>
        </div>
        <div style={{ borderTop: `1px solid ${LINE}`, paddingTop: 16, fontSize: 13, color: MUTED, lineHeight: 1.9 }}>
          <div>Орендна плата: −{fmt(rent)} ₴/рік</div>
          <div>Додаткові витрати: −{fmt(costs)} ₴/рік</div>
          <div>Очікуваний дохід: +{fmt(revenue)} ₴/рік</div>
          {paybackMonths != null && <div style={{ marginTop: 8, color: "#1C1B1A", fontWeight: 500 }}>Окупність вкладень: ~{Math.ceil(paybackMonths)} міс.</div>}
        </div>

        {pipelineItemId && (
          <div style={{ borderTop: `1px solid ${LINE}`, marginTop: 20, paddingTop: 20, display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
            <button
              onClick={saveToPipeline}
              disabled={saveStatus === "saving" || rent === 0}
              style={{
                background: saveStatus === "saved" ? GREEN : "#1C1B1A",
                color: "white",
                border: "none",
                padding: "12px 22px",
                borderRadius: 8,
                fontWeight: 500,
                fontSize: 14,
                cursor: saveStatus === "saving" || rent === 0 ? "default" : "pointer",
                opacity: rent === 0 ? 0.5 : 1,
              }}
            >
              {saveStatus === "saving" ? "Зберігаю..." : saveStatus === "saved" ? "✓ Збережено, повертаю в кабінет..." : "💾 Зберегти в конвеєр"}
            </button>
            {saveStatus === "error" && <span style={{ color: "#991B1B", fontSize: 13 }}>Не вдалось зберегти, спробуй ще раз.</span>}
            <span style={{ color: MUTED, fontSize: 12.5 }}>Картка лота в конвеєрі покаже цю дохідність одразу після збереження.</span>
          </div>
        )}
      </div>
    </div>
  );
}

export default function SalesCalculatorPage() {
  return (
    <Suspense fallback={<div className="page-pad" style={{ maxWidth: 820, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Завантаження...</div>}>
      <SalesCalculatorContent />
    </Suspense>
  );
}
