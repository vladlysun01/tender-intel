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

      {/* Тимчасова адреса (проєкт ще перейде на власну корпоративну пошту) —
          явно позначено як тимчасову, щоб не виглядало як помилка. */}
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
        <a href="mailto:teacher_plan_ai@proton.me" style={{ color: "#1C1B1A", fontSize: 17, fontWeight: 500, textDecoration: "none" }}>
          teacher_plan_ai@proton.me
        </a>
        <div style={{ color: MUTED, fontSize: 13 }}>Тимчасова адреса — незабаром перейдемо на власну корпоративну пошту.</div>
      </div>

      {/* Реквізити продавця — обов'язкові для публічної оферти й вимог
          платіжного партнера LiqPay (лист LiqPay, 2026-09-29: "Зазначте
          юридичну адресу вашої компанії на сайті" — повна адреса, рівня
          області було недостатньо). Для ФОП юридична адреса = адреса
          реєстрації місця проживання, окремої "орендованої" юр. адреси,
          як у ТОВ, тут не буває. */}
      <div style={{ marginTop: 28 }}>
        <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
          Реквізити продавця
        </div>
        <div style={{ fontSize: 14.5, lineHeight: 1.9, color: "#1C1B1A" }}>
          Фізична особа-підприємець Лисун Владислав Сергійович
          <br />
          РНОКПП (ІПН): 3494908755
          <br />
          Місцезнаходження: Україна, Харківська область, м. Золочів, вул. Народна, 4
        </div>
      </div>

      <p style={{ color: MUTED, fontSize: 14, borderTop: `1px solid ${LINE}`, paddingTop: 20, marginTop: 28 }}>
        TenderIntel не є державним органом і не афілійований з ДП «Прозорро» чи Мінекономіки — це незалежний
        аналітичний сервіс, що працює з відкритими даними державних закупівель через публічне API Prozorro.
      </p>
    </LegalPage>
  );
}
