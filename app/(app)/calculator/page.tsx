"use client";

import { useState } from "react";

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
};

export default function CalculatorPage() {
  const [bidAmount, setBidAmount] = useState("");
  const [costAmount, setCostAmount] = useState("");
  const [logisticsPct, setLogisticsPct] = useState("3");
  const [taxPct, setTaxPct] = useState("18");
  const [penaltyRiskPct, setPenaltyRiskPct] = useState("2");

  const bid = Number(bidAmount) || 0;
  const cost = Number(costAmount) || 0;
  const logistics = bid * (Number(logisticsPct) || 0) / 100;
  const tax = bid * (Number(taxPct) || 0) / 100;
  const penaltyRisk = bid * (Number(penaltyRiskPct) || 0) / 100;

  const netProfit = bid - cost - logistics - tax - penaltyRisk;
  const marginPct = bid > 0 ? (netProfit / bid) * 100 : 0;

  return (
    <div style={{ maxWidth: 800, margin: "0 auto", padding: "60px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        TenderIntel · калькулятор
      </div>
      <h1 style={{ fontSize: 32, fontWeight: 500, marginBottom: 8 }}>Калькулятор реального прибутку</h1>
      <p style={{ color: MUTED, fontSize: 15, marginBottom: 40, maxWidth: 560 }}>
        "Виграв" не означає "заробив" — рахуємо чистий прибуток з урахуванням податків, логістики і ризику штрафів.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 40 }}>
        <div>
          <label style={{ fontSize: 13, color: MUTED, marginBottom: 6, display: "block" }}>Сума ставки (₴)</label>
          <input style={inputStyle} value={bidAmount} onChange={(e) => setBidAmount(e.target.value)} placeholder="0" />
        </div>
        <div>
          <label style={{ fontSize: 13, color: MUTED, marginBottom: 6, display: "block" }}>Собівартість товару/послуги (₴)</label>
          <input style={inputStyle} value={costAmount} onChange={(e) => setCostAmount(e.target.value)} placeholder="0" />
        </div>
        <div>
          <label style={{ fontSize: 13, color: MUTED, marginBottom: 6, display: "block" }}>Логістика (% від ставки)</label>
          <input style={inputStyle} value={logisticsPct} onChange={(e) => setLogisticsPct(e.target.value)} />
        </div>
        <div>
          <label style={{ fontSize: 13, color: MUTED, marginBottom: 6, display: "block" }}>Податки (% від ставки)</label>
          <input style={inputStyle} value={taxPct} onChange={(e) => setTaxPct(e.target.value)} />
        </div>
        <div>
          <label style={{ fontSize: 13, color: MUTED, marginBottom: 6, display: "block" }}>Резерв на ризик штрафів (%)</label>
          <input style={inputStyle} value={penaltyRiskPct} onChange={(e) => setPenaltyRiskPct(e.target.value)} />
        </div>
      </div>

      <div style={{ background: GRAY_BG, borderRadius: 12, padding: "32px 28px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 20 }}>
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
          <div>Податки: −{fmt(tax)} ₴</div>
          <div>Резерв на штрафи: −{fmt(penaltyRisk)} ₴</div>
        </div>
      </div>
    </div>
  );
}
