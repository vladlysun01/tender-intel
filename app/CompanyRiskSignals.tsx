/**
 * app/CompanyRiskSignals.tsx
 *
 * "Тендерні ризик-сигнали" — вузька, специфічна для держзакупівель версія
 * того, за що YouControl бере 6500 грн/міс широким набором держреєстрів.
 * Рахуємо тільки з власної тендерної історії (get_company_risk_signals,
 * надійно, завжди доступно) — формулювання навмисно обережні: це
 * статистичні сигнали для перевірки, а не звинувачення чи висновок про
 * компанію.
 *
 * Раніше жив тільки в CompanyDetail.tsx (повна сторінка компанії) — на
 * сторінці списку (companies/page.tsx) цих сигналів не було взагалі,
 * хоча там теж є розгорнуте дошьє. Виніс сюди спільним компонентом,
 * додавши 2026-09-20 ще два сигнали (shared_address_count,
 * sole_bidder_win_pct) поруч з trьома вже існуючими.
 */

const GREEN = "#1F7A4D";
const MUTED = "#87877F";

export type CompanyRiskData = {
  total_wins?: number | null;
  buyer_concentration_pct?: number | null;
  top_buyer_name?: string | null;
  category_spread_count?: number | null;
  recent_win_share_pct?: number | null;
  shared_address_count?: number | null;
  sole_bidder_wins?: number | null;
  sole_bidder_win_pct?: number | null;
};

export default function CompanyRiskSignals({ risk }: { risk: CompanyRiskData }) {
  const flags: string[] = [];

  if ((risk.total_wins ?? 0) >= 3 && (risk.buyer_concentration_pct ?? 0) >= 70) {
    flags.push(
      `${risk.buyer_concentration_pct}% усіх перемог — від одного замовника (${risk.top_buyer_name}). Може означати стабільне партнерство або обмежену конкуренцію на цих тендерах — варто перевірити умови окремо.`
    );
  }
  if ((risk.category_spread_count ?? 0) >= 8) {
    flags.push(
      `Подавалась у ${risk.category_spread_count} різних категоріях товарів/послуг — нетипово широкий розкид для спеціалізованого постачальника.`
    );
  }
  if ((risk.total_wins ?? 0) >= 5 && (risk.recent_win_share_pct ?? 0) >= 70) {
    flags.push(
      `${risk.recent_win_share_pct}% перемог за останні 6 місяців — помітне прискорення активності відносно всієї історії компанії.`
    );
  }
  if ((risk.shared_address_count ?? 0) >= 2) {
    flags.push(`Адреса реєстрації спільна ще з ${risk.shared_address_count} компаніями — можлива адреса масової реєстрації.`);
  }
  if ((risk.total_wins ?? 0) >= 3 && (risk.sole_bidder_wins ?? 0) >= 3 && (risk.sole_bidder_win_pct ?? 0) >= 50) {
    flags.push(`${risk.sole_bidder_win_pct}% перемог — як єдиний учасник тендеру, без реальної конкуренції.`);
  }

  return (
    <div>
      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Тендерні ризик-сигнали
      </div>
      {!risk.total_wins ? (
        <div style={{ color: MUTED, fontSize: 14 }}>
          Замало даних для ризик-сигналів — компанія ще не має зафіксованих перемог у нашій базі.
        </div>
      ) : flags.length === 0 ? (
        <div style={{ display: "flex", alignItems: "center", gap: 10, color: MUTED, fontSize: 14 }}>
          <span style={{ color: GREEN }}>✓</span> Явних ризик-сигналів у тендерній історії не виявлено.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {flags.map((f, i) => (
            <div
              key={i}
              style={{
                display: "flex",
                gap: 10,
                alignItems: "flex-start",
                background: "#FBF1DA",
                border: "1px solid #E8D5A3",
                borderRadius: 10,
                padding: "12px 16px",
                fontSize: 13.5,
                lineHeight: 1.6,
                color: "#6B4E12",
              }}
            >
              <span>⚑</span>
              <span>{f}</span>
            </div>
          ))}
        </div>
      )}
      <div style={{ color: MUTED, fontSize: 12, marginTop: 10 }}>
        Рахується лише з тендерної історії в нашій базі. Судові справи, борги й санкції — окремо, за посиланням на opendatabot.
      </div>
    </div>
  );
}
