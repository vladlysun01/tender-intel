/**
 * app/CompanyEdrInfo.tsx
 *
 * Дані з відкритого ЄДР (edr_extract, scripts/sync-edr.ts) — керівник,
 * засновники, бенефіціари, статус, банкрутство/припинення. Окремо від
 * CompanyRiskSignals (те — статистичні сигнали з нашої тендерної
 * історії; це — прямі факти з держреєстру). Якщо для ЄДРПОУ немає
 * запису (компанія ще не потрапила у зіставлення чи синк ще не
 * запускався) — просто нічого не рендеримо, без "не знайдено".
 *
 * founders/beneficiaries/director_name — МАСИВИ (по одному запису на
 * засновника/бенефіціара/підписанта), не один суцільний рядок — інакше
 * при кількох засновниках межі між ними губились: усередині одного
 * запису теж "; "-роздільники (ім'я; громадянство: X; частка - Y), тим
 * самим символом, що й між записами (знайдено користувачем 2026-09-20).
 * Кожен запис тут розбивається на "ім'я" (перша частина) + деталі
 * (решта) для структурованого відображення.
 */

const MUTED = "#87877F";
const RED_BG = "#FEECEC";
const RED_BORDER = "#E8A5A5";
const RED_TEXT = "#8A1F1F";
const GREEN = "#1F7A4D";
const LINE = "#E4E3DF";

export type EdrData = {
  edrpou: string;
  stan?: string | null;
  director_name?: string[] | null;
  founders?: string[] | null;
  beneficiaries?: string[] | null;
  is_terminated?: boolean;
  termination_info?: string | null;
  bankruptcy_info?: string | null;
  synced_at?: string | null;
};

function EntryList({ entries }: { entries: string[] }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {entries.map((entry, i) => {
        const parts = entry
          .split(";")
          .map((p) => p.trim())
          .filter(Boolean);
        const [head, ...rest] = parts;
        return (
          <div key={i} style={{ paddingLeft: 10, borderLeft: `2px solid ${LINE}` }}>
            <div style={{ fontWeight: 500 }}>{head}</div>
            {rest.length > 0 && <div style={{ color: MUTED, fontSize: 12.5 }}>{rest.join(" · ")}</div>}
          </div>
        );
      })}
    </div>
  );
}

export default function CompanyEdrInfo({ edr }: { edr: EdrData | null | undefined }) {
  if (!edr) return null;

  const hardFlags: string[] = [];
  if (edr.is_terminated) {
    hardFlags.push(`Компанія припинена/у процесі припинення${edr.termination_info ? ` (${edr.termination_info})` : ""}.`);
  }
  if (edr.bankruptcy_info) {
    hardFlags.push(`У процедурі банкрутства/санації: ${edr.bankruptcy_info}`);
  }

  return (
    <div style={{ marginTop: 16 }}>
      {hardFlags.length > 0 && (
        <div style={{ background: RED_BG, border: `1px solid ${RED_BORDER}`, borderRadius: 10, padding: "12px 16px", marginBottom: 14 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: RED_TEXT, textTransform: "uppercase", marginBottom: 6 }}>
            🛑 Дані ЄДР
          </div>
          {hardFlags.map((f, i) => (
            <div key={i} style={{ fontSize: 13.5, color: RED_TEXT, lineHeight: 1.6 }}>
              {f}
            </div>
          ))}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 16, fontSize: 13.5 }}>
        <div>
          <div style={{ color: MUTED, fontSize: 11, textTransform: "uppercase", marginBottom: 6 }}>Керівник (ЄДР)</div>
          {edr.director_name && edr.director_name.length > 0 ? <EntryList entries={edr.director_name} /> : "—"}
        </div>
        <div>
          <div style={{ color: MUTED, fontSize: 11, textTransform: "uppercase", marginBottom: 3 }}>Статус ЄДР</div>
          <div style={{ color: edr.is_terminated ? RED_TEXT : GREEN }}>{edr.stan ?? "—"}</div>
        </div>
        {edr.founders && edr.founders.length > 0 && (
          <div style={{ gridColumn: "1 / -1" }}>
            <div style={{ color: MUTED, fontSize: 11, textTransform: "uppercase", marginBottom: 6 }}>Засновники</div>
            <EntryList entries={edr.founders} />
          </div>
        )}
        {edr.beneficiaries && edr.beneficiaries.length > 0 && (
          <div style={{ gridColumn: "1 / -1" }}>
            <div style={{ color: MUTED, fontSize: 11, textTransform: "uppercase", marginBottom: 6 }}>Кінцеві бенефіціари</div>
            <EntryList entries={edr.beneficiaries} />
          </div>
        )}
      </div>
      <div style={{ color: MUTED, fontSize: 11, marginTop: 12 }}>
        Джерело: відкритий датасет ЄДР (data.gov.ua), синхронізовано {edr.synced_at ? new Date(edr.synced_at).toLocaleDateString("uk-UA") : "—"}.
      </div>
    </div>
  );
}
