/**
 * app/CompanyDebtInfo.tsx
 *
 * Активні виконавчі провадження з Єдиного реєстру боржників (Мін'юст,
 * scripts/sync-debtors.ts) — окремо від CompanyEdrInfo (ЄДР) і
 * CompanyRiskSignals (наша статистика), бо це третє незалежне джерело.
 * На відміну від ЄДР (1 компанія = 1 запис) тут природне 1:N — компанія
 * може мати кілька проваджень одночасно, тому масив, а не один об'єкт.
 */

const MUTED = "#87877F";
const RED_BG = "#FEECEC";
const RED_BORDER = "#E8A5A5";
const RED_TEXT = "#8A1F1F";
const LINE = "#E4E3DF";

export type DebtRecord = {
  id: string;
  vp_ordernum: string | null;
  vd_cat: string | null;
  org_name: string | null;
};

const MAX_SHOWN = 8;

export default function CompanyDebtInfo({ debts }: { debts: DebtRecord[] | null | undefined }) {
  if (!debts || debts.length === 0) return null;

  const shown = debts.slice(0, MAX_SHOWN);
  const remaining = debts.length - shown.length;

  return (
    <div style={{ background: RED_BG, border: `1px solid ${RED_BORDER}`, borderRadius: 10, padding: "12px 16px", marginTop: 14 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: RED_TEXT, textTransform: "uppercase", marginBottom: 8 }}>
        🛑 Виконавчі провадження (Реєстр боржників, {debts.length})
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {shown.map((d) => (
          <div key={d.id} style={{ paddingLeft: 10, borderLeft: `2px solid ${LINE}` }}>
            <div style={{ fontWeight: 500, color: RED_TEXT }}>{d.vd_cat ?? "Категорія стягнення не вказана"}</div>
            <div style={{ color: MUTED, fontSize: 12.5 }}>
              № {d.vp_ordernum ?? "—"} · {d.org_name ?? "орган не вказано"}
            </div>
          </div>
        ))}
      </div>
      {remaining > 0 && (
        <div style={{ color: MUTED, fontSize: 12.5, marginTop: 8 }}>...і ще {remaining}.</div>
      )}
      <div style={{ color: MUTED, fontSize: 11, marginTop: 8 }}>
        Джерело: Єдиний реєстр боржників (data.gov.ua, Мін'юст).
      </div>
    </div>
  );
}
