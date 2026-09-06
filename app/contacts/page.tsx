import type { Metadata } from "next";
import LegalPage from "../LegalPage";

export const metadata: Metadata = {
  title: "Контакти",
  description: "Звʼязатись з командою TenderIntel — питання, пропозиції, підтримка.",
  alternates: { canonical: "/contacts" },
};

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";

export default function ContactsPage() {
  return (
    <LegalPage eyebrow="TenderIntel · контакти" title="Звʼяжись з нами">
      <p>
        TenderIntel — незалежний український сервіс моніторингу тендерів Prozorro. Пишіть з будь-яким питанням:
        технічна підтримка, пропозиції щодо функціоналу, помилка в даних, співпраця.
      </p>

      <div
        style={{
          background: "#F3F3F1",
          borderRadius: 12,
          padding: "24px 28px",
          margin: "28px 0",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <div>
          <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 4 }}>
            Email
          </div>
          <a href="mailto:vladlysun01@gmail.com" style={{ color: "#1C1B1A", fontSize: 17, fontWeight: 500, textDecoration: "none" }}>
            vladlysun01@gmail.com
          </a>
        </div>
        <div style={{ color: MUTED, fontSize: 13.5 }}>
          Відповідаємо, як правило, впродовж 1-2 робочих днів.
        </div>
      </div>

      <p style={{ color: MUTED, fontSize: 14, borderTop: `1px solid ${LINE}`, paddingTop: 20 }}>
        TenderIntel не є державним органом і не афілійований з ДП «Прозорро» чи Мінекономіки — це незалежний
        аналітичний сервіс, що працює з відкритими даними державних закупівель через публічне API Prozorro.
      </p>
    </LegalPage>
  );
}
