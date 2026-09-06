"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";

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

// ROADMAP: "чернетка витрат" — швидко накидати статті собівартості (матеріали,
// зарплата, транспорт...), а не рахувати суму в голові перед тим, як ввести
// одне число. Сума полів рахується сама.
function CalculatorContent() {
  const searchParams = useSearchParams();

  const [bidAmount, setBidAmount] = useState("");
  const [prefilledFrom, setPrefilledFrom] = useState<string | null>(null);
  const [costItems, setCostItems] = useState<CostItem[]>([newCostItem()]);
  const [logisticsPct, setLogisticsPct] = useState("3");
  const [bankFeePct, setBankFeePct] = useState("1.5");
  const [penaltyRiskPct, setPenaltyRiskPct] = useState("2");
  // Спрощена система (5% з обороту) — типово для ФОП/малого бізнесу, що бере
  // участь у тендерах, тому дефолт. Загальна система (18% з ПРИБУТКУ, не з
  // усієї суми ставки — стара версія калькулятора рахувала податок від
  // повної суми ставки, що для загальної системи занижувало б прибуток
  // у рази) — перемикається нижче.
  const [taxBasis, setTaxBasis] = useState<"revenue" | "profit">("revenue");
  const [taxPct, setTaxPct] = useState("5");

  useEffect(() => {
    const bid = searchParams.get("bid");
    const title = searchParams.get("title");
    if (bid) {
      setBidAmount(bid);
      setPrefilledFrom(title ? decodeURIComponent(title) : "тендеру");
    }
  }, [searchParams]);

  const bid = Number(bidAmount) || 0;
  const cost = costItems.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const logistics = (bid * (Number(logisticsPct) || 0)) / 100;
  const bankFee = (bid * (Number(bankFeePct) || 0)) / 100;
  const penaltyRisk = (bid * (Number(penaltyRiskPct) || 0)) / 100;

  const profitBeforeTax = bid - cost - logistics - bankFee - penaltyRisk;
  const tax =
    taxBasis === "revenue"
      ? (bid * (Number(taxPct) || 0)) / 100
      : (Math.max(0, profitBeforeTax) * (Number(taxPct) || 0)) / 100;

  const netProfit = profitBeforeTax - tax;
  const marginPct = bid > 0 ? (netProfit / bid) * 100 : 0;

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
        TenderIntel · калькулятор
      </div>
      <h1 style={{ fontSize: 32, fontWeight: 500, marginBottom: 8 }}>Калькулятор реального прибутку</h1>
      <p style={{ color: MUTED, fontSize: 15, marginBottom: prefilledFrom ? 12 : 40, maxWidth: 560 }}>
        "Виграв" не означає "заробив" — рахуємо чистий прибуток з урахуванням податків, логістики, банківської комісії й ризику штрафів.
      </p>
      {prefilledFrom && (
        <div style={{ background: GRAY_BG, borderRadius: 8, padding: "10px 14px", fontSize: 13, color: MUTED, marginBottom: 28 }}>
          Сума підставлена з рекомендованої ціни для "{prefilledFrom}" — зміни будь-яке поле нижче.
        </div>
      )}

      <div style={{ marginBottom: 28 }}>
        <label style={labelStyle}>Сума ставки (₴)</label>
        <input style={inputStyle} value={bidAmount} onChange={(e) => setBidAmount(e.target.value)} placeholder="0" />
      </div>

      {/* Чернетка витрат */}
      <div style={{ marginBottom: 28 }}>
        <label style={labelStyle}>Собівартість — статті витрат</label>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {costItems.map((item) => (
            <div key={item.id} className="cost-row" style={{ display: "flex", gap: 8 }}>
              <input
                style={{ ...inputStyle, flex: 2 }}
                value={item.label}
                onChange={(e) => updateCostItem(item.id, "label", e.target.value)}
                placeholder="напр. матеріали, зарплата, транспорт"
              />
              <input
                style={{ ...inputStyle, flex: 1 }}
                value={item.amount}
                onChange={(e) => updateCostItem(item.id, "amount", e.target.value)}
                placeholder="0 ₴"
              />
              <button
                onClick={() => removeCostItem(item.id)}
                disabled={costItems.length === 1}
                style={{
                  border: "none",
                  background: "none",
                  color: costItems.length === 1 ? LINE : MUTED,
                  cursor: costItems.length === 1 ? "default" : "pointer",
                  fontSize: 18,
                  padding: "0 8px",
                }}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
        <button
          onClick={addCostItem}
          style={{
            marginTop: 10,
            background: "none",
            border: `1px dashed ${LINE}`,
            borderRadius: 8,
            padding: "8px 14px",
            fontSize: 13,
            color: GREEN,
            cursor: "pointer",
          }}
        >
          + Додати статтю витрат
        </button>
        <div style={{ marginTop: 10, fontSize: 13, color: MUTED }}>
          Разом собівартість: <b style={{ color: "#1C1B1A" }}>{fmt(cost)} ₴</b>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 20, marginBottom: 12 }}>
        <div>
          <label style={labelStyle}>Логістика (% від ставки)</label>
          <input style={inputStyle} value={logisticsPct} onChange={(e) => setLogisticsPct(e.target.value)} />
        </div>
        <div>
          <label style={labelStyle}>Резерв на ризик штрафів (%)</label>
          <input style={inputStyle} value={penaltyRiskPct} onChange={(e) => setPenaltyRiskPct(e.target.value)} />
        </div>
        <div>
          <label style={labelStyle}>Банківська гарантія / комісії (% від ставки)</label>
          <input style={inputStyle} value={bankFeePct} onChange={(e) => setBankFeePct(e.target.value)} />
        </div>
      </div>
      <p style={{ color: MUTED, fontSize: 12.5, marginTop: -4, marginBottom: 28, lineHeight: 1.5 }}>
        Забезпечення тендерної пропозиції зазвичай оформлюють банківською гарантією (не "заморожуючи" саму суму) — банк бере за це комісію, плюс комісії за міжбанківські перекази з розрахунками замовника. Типово 1-3% залежно від банку й строку.
      </p>

      <div style={{ marginBottom: 40 }}>
        <label style={labelStyle}>Податок</label>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <select
            value={taxBasis}
            onChange={(e) => {
              const next = e.target.value as "revenue" | "profit";
              setTaxBasis(next);
              setTaxPct(next === "revenue" ? "5" : "18");
            }}
            style={{ ...inputStyle, flex: 2 }}
          >
            <option value="revenue">Спрощена система — % з обороту (від суми ставки)</option>
            <option value="profit">Загальна система — податок на прибуток (% від чистого прибутку)</option>
          </select>
          <input style={{ ...inputStyle, flex: 1 }} value={taxPct} onChange={(e) => setTaxPct(e.target.value)} />
        </div>
        <p style={{ color: MUTED, fontSize: 12.5, marginTop: 8, lineHeight: 1.5 }}>
          {taxBasis === "revenue"
            ? "3-та група ФОП без ПДВ — 5% з обороту (типово для малого бізнесу, що бере участь у тендерах)."
            : "Податок на прибуток рахується від суми ПІСЛЯ вирахування собівартості, логістики, банківських комісій і резерву на штрафи — не від повної суми ставки."}
        </p>
      </div>

      <div style={{ background: GRAY_BG, borderRadius: 12, padding: "32px 28px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 20, flexWrap: "wrap", gap: 20 }}>
          <div>
            <div style={{ fontSize: 13, color: MUTED, textTransform: "uppercase", marginBottom: 6 }}>Чистий прибуток</div>
            <div style={{ fontWeight: 100, fontSize: 44, color: netProfit >= 0 ? GREEN : "#991B1B" }}>
              {fmt(netProfit)} ₴
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 13, color: MUTED, textTransform: "uppercase", marginBottom: 6 }}>Маржа</div>
            <div style={{ fontWeight: 100, fontSize: 44 }}>{marginPct.toFixed(1)}%</div>
          </div>
        </div>
        <div style={{ borderTop: `1px solid ${LINE}`, paddingTop: 16, fontSize: 13, color: MUTED, lineHeight: 1.9 }}>
          <div>Собівартість: −{fmt(cost)} ₴</div>
          <div>Логістика: −{fmt(logistics)} ₴</div>
          <div>Банківська гарантія / комісії: −{fmt(bankFee)} ₴</div>
          <div>Резерв на штрафи: −{fmt(penaltyRisk)} ₴</div>
          <div>Податок ({taxBasis === "revenue" ? "з обороту" : "з прибутку"}): −{fmt(tax)} ₴</div>
        </div>
      </div>
    </div>
  );
}

export default function CalculatorPage() {
  return (
    <Suspense fallback={<div className="page-pad" style={{ maxWidth: 820, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Завантаження...</div>}>
      <CalculatorContent />
    </Suspense>
  );
}
