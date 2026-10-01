// Спільний футер на кожній сторінці (лендінг, кабінет, дашборд тощо) —
// підключений у кореневому layout.tsx, тому один компонент покриває весь сайт.
// Той самий "преміальний" темно-зелений→чорний градієнт, що й у чорних секціях
// лендінгу (не суцільна плашка) — щоб футер читався як частина того самого
// візуального язика, а не окремий блок.
const LINE_DARK = "rgba(255,255,255,0.1)";
const MUTED_LIGHT = "#9FC2AE";
const GREEN_LIGHT = "#3FAE7A";

const PRODUCT_LINKS = [
  { href: "/dashboard", label: "Тендери" },
  { href: "/plans", label: "Плани закупівель" },
  { href: "/companies", label: "Досьє компаній" },
  { href: "/radar", label: "Радар переторгів" },
  { href: "/trends", label: "Динаміка цін" },
  { href: "/calculator", label: "Калькулятор прибутку" },
];

// Персона-лендінги (2026-10-01) — реальні внутрішні посилання, не лише
// запис у sitemap.xml (той самий урок з попереднього SEO-аудиту: Google
// довіряє сторінці більше, коли на неї ведуть реальні посилання на сайті).
const FOR_LINKS = [
  { href: "/for/construction", label: "Будівельним компаніям" },
  { href: "/for/it", label: "ІТ-компаніям" },
  { href: "/for/suppliers", label: "Постачальникам товарів" },
  { href: "/for/agencies", label: "Тендерним агенціям" },
];

const LEGAL_LINKS = [
  { href: "/contacts", label: "Контакти" },
  { href: "/privacy", label: "Політика конфіденційності" },
  { href: "/terms", label: "Публічна оферта" },
  { href: "/refund", label: "Умови повернення коштів" },
];

export default function Footer() {
  return (
    <footer
      style={{
        background: "linear-gradient(175deg, #12291E 0%, #0A1712 45%, #050705 100%)",
        color: "white",
        position: "relative",
      }}
    >
      {/* тонка світна лінія зверху — межа з попереднім блоком, а не різкий обрив */}
      <div
        style={{
          height: 1,
          background: "linear-gradient(90deg, transparent, rgba(63,174,122,0.5), transparent)",
        }}
      />
      <style>{`
        .footer-link { transition: color .15s ease; }
        .footer-link:hover { color: ${GREEN_LIGHT} !important; }
      `}</style>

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
              <a key={l.href} href={l.href} className="footer-link" style={{ color: "white", fontSize: 13.5, textDecoration: "none" }}>
                {l.label}
              </a>
            ))}
          </div>
        </div>

        <div>
          <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: MUTED_LIGHT, marginBottom: 14 }}>
            Для кого
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {FOR_LINKS.map((l) => (
              <a key={l.href} href={l.href} className="footer-link" style={{ color: "white", fontSize: 13.5, textDecoration: "none" }}>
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
              <a key={l.href} href={l.href} className="footer-link" style={{ color: "white", fontSize: 13.5, textDecoration: "none" }}>
                {l.label}
              </a>
            ))}
          </div>
        </div>

        <div>
          <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: MUTED_LIGHT, marginBottom: 14 }}>
            Звʼязок
          </div>
          {/* support@tender-intel.com — брендована адреса на власному домені
              (безкоштовний форвардинг Porkbun → реальна скринька), 2026-09-30.
              Раніше тут навмисно не показували особистий proton.me email. */}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <a href="mailto:support@tender-intel.com" className="footer-link" style={{ color: "white", fontSize: 13.5, textDecoration: "none" }}>
              support@tender-intel.com
            </a>
            {/* Бот сповіщень за критеріями тендерів роками працював без жодного
                посилання на сайті (запит користувача, 2026-09-26) — тепер видно
                і анонімним відвідувачам лендінгу, не лише в кабінеті. */}
            <a
              href="https://t.me/tender_intel_newsBot"
              target="_blank"
              rel="noreferrer"
              className="footer-link"
              style={{ color: "white", fontSize: 13.5, textDecoration: "none" }}
            >
              Telegram-бот сповіщень
            </a>
          </div>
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
        <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
          Незалежний сервіс, не афілійований з ДП «Прозорро»
          {/* Вимога LiqPay до сайту мерчанта (2026-09-29): показати актуальний
              логотип LiqPay (офіційний SVG з їхнього brand book, не намальований
              заново). Лого темно-сіре/градієнтне — розраховане на світлий фон,
              тому в білій "плашці", а не прямо на темному футері. */}
          <a
            href="https://www.liqpay.ua"
            target="_blank"
            rel="noreferrer"
            style={{ display: "inline-flex", alignItems: "center", background: "white", borderRadius: 6, padding: "5px 10px", lineHeight: 0 }}
            aria-label="Оплата через LiqPay"
          >
            <img src="/liqpay-logo.svg" alt="LiqPay" width={78} height={16} style={{ display: "block" }} />
          </a>
        </span>
      </div>
    </footer>
  );
}
