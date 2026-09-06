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

      {/* Контактна пошта тимчасово не вказана — переходимо на корпоративну
          адресу, актуальна зʼявиться тут найближчим часом. */}
      <div
        style={{
          background: "#F3F3F1",
          borderRadius: 12,
          padding: "24px 28px",
          margin: "28px 0",
          display: "flex",
          flexDirection: "column",
          gap: 6,
        }}
      >
        <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500 }}>
          Email
        </div>
        <div style={{ color: MUTED, fontSize: 14.5 }}>
          Контактна адреса зʼявиться тут найближчим часом — переходимо на корпоративну пошту.
        </div>
      </div>

      <p style={{ color: MUTED, fontSize: 14, borderTop: `1px solid ${LINE}`, paddingTop: 20 }}>
        TenderIntel не є державним органом і не афілійований з ДП «Прозорро» чи Мінекономіки — це незалежний
        аналітичний сервіс, що працює з відкритими даними державних закупівель через публічне API Prozorro.
      </p>
    </LegalPage>
  );
}
