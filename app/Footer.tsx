// Спільний футер на кожній сторінці (лендінг, кабінет, дашборд тощо) —
// підключений у кореневому layout.tsx, тому один компонент покриває весь сайт.
const FOOTER_BG = "#0F3D28"; // темно-зелений, темніший за акцентний GREEN (#1F7A4D)
const LINE_DARK = "rgba(255,255,255,0.12)";
const MUTED_LIGHT = "#9FC2AE";

const PRODUCT_LINKS = [
  { href: "/dashboard", label: "Тендери" },
  { href: "/plans", label: "Плани закупівель" },
  { href: "/companies", label: "Досьє компаній" },
  { href: "/radar", label: "Радар переторгів" },
  { href: "/trends", label: "Динаміка цін" },
  { href: "/calculator", label: "Калькулятор прибутку" },
];

const LEGAL_LINKS = [
  { href: "/contacts", label: "Контакти" },
  { href: "/privacy", label: "Політика конфіденційності" },
  { href: "/terms", label: "Публічна оферта" },
  { href: "/refund", label: "Умови повернення коштів" },
];

export default function Footer() {
  return (
    <footer style={{ background: FOOTER_BG, color: "white" }}>
      <div
        style={{
          maxWidth: 1100,
          margin: "0 auto",
          padding: "56px 32px 32px",
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
          gap: 32,
        }}
      >
        <div>
          <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 19, marginBottom: 10 }}>
            TenderIntel
          </div>
          <p style={{ color: MUTED_LIGHT, fontSize: 13.5, lineHeight: 1.7, maxWidth: 260 }}>
            Моніторинг та AI-аналітика тендерів Prozorro для українського бізнесу — знайти тендер, оцінити шанси,
            підготувати заявку.
          </p>
        </div>

        <div>
          <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: MUTED_LIGHT, marginBottom: 14 }}>
            Продукт
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {PRODUCT_LINKS.map((l) => (
              <a key={l.href} href={l.href} style={{ color: "white", fontSize: 13.5, textDecoration: "none" }}>
                {l.label}
              </a>
            ))}
          </div>
        </div>

        <div>
          <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: MUTED_LIGHT, marginBottom: 14 }}>
            Інформація
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {LEGAL_LINKS.map((l) => (
              <a key={l.href} href={l.href} style={{ color: "white", fontSize: 13.5, textDecoration: "none" }}>
                {l.label}
              </a>
            ))}
          </div>
        </div>

        <div>
          <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: MUTED_LIGHT, marginBottom: 14 }}>
            Звʼязок
          </div>
          <a href="mailto:vladlysun01@gmail.com" style={{ color: "white", fontSize: 13.5, textDecoration: "none" }}>
            vladlysun01@gmail.com
          </a>
        </div>
      </div>

      <div
        style={{
          borderTop: `1px solid ${LINE_DARK}`,
          padding: "18px 32px",
          maxWidth: 1100,
          margin: "0 auto",
          display: "flex",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 8,
          fontSize: 12.5,
          color: MUTED_LIGHT,
        }}
      >
        <span>© {new Date().getFullYear()} TenderIntel. Дані держзакупівель — з відкритого API Prozorro.</span>
        <span>Незалежний сервіс, не афілійований з ДП «Прозорро»</span>
      </div>
    </footer>
  );
}
