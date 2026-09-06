// Спільна обгортка для публічних інформаційних сторінок (контакти, політика
// конфіденційності, оферта, повернення коштів) — проста стаття, без логіну.
const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";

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
    <div>
      <nav
        style={{
          borderBottom: `1px solid ${LINE}`,
          padding: "20px 32px",
        }}
      >
        <a
          href="/"
          style={{
            fontFamily: "'Fraunces', serif",
            fontWeight: 500,
            fontSize: 18,
            color: "#1C1B1A",
            textDecoration: "none",
          }}
        >
          TenderIntel
        </a>
      </nav>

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
    </div>
  );
}
