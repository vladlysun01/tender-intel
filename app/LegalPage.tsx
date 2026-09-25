// Спільна обгортка для публічних інформаційних сторінок (контакти, політика
// конфіденційності, оферта, повернення коштів, новини) — проста стаття.
// PublicNav (2026-09-26) сама вирішує AppShell/SiteNav+CTA залежно від
// сесії — раніше тут рендерився голий SiteNav, і залогінений користувач
// не мав звідси шляху назад у застосунок (знайдено на /news, той самий
// компонент лежить під усіма цими сторінками).
import PublicNav from "./PublicNav";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";

export default function LegalPage({
  eyebrow,
  title,
  updated,
  children,
}: {
  eyebrow: string;
  title: string;
  updated?: string;
  children: React.ReactNode;
}) {
  return (
    <PublicNav>
      <div className="page-pad" style={{ maxWidth: 760, margin: "0 auto", padding: "60px 32px 100px" }}>
        <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
          {eyebrow}
        </div>
        <h1 style={{ fontFamily: "'Fraunces', serif", fontSize: 34, fontWeight: 500, marginBottom: 8 }}>{title}</h1>
        {updated && <div style={{ color: MUTED, fontSize: 13, marginBottom: 40 }}>Востаннє оновлено: {updated}</div>}
        <div
          style={{
            fontSize: 15.5,
            lineHeight: 1.8,
            color: "#1C1B1A",
            marginTop: updated ? 0 : 32,
          }}
        >
          {children}
        </div>
      </div>
    </PublicNav>
  );
}
