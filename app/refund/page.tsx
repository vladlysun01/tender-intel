import type { Metadata } from "next";
import LegalPage from "../LegalPage";

export const metadata: Metadata = {
  title: "Умови повернення коштів",
  description: "Політика повернення коштів TenderIntel.",
  alternates: { canonical: "/refund" },
};

const GREEN = "#1F7A4D";
const h2: React.CSSProperties = { fontFamily: "'Fraunces', serif", fontSize: 21, fontWeight: 500, marginTop: 40, marginBottom: 14 };
const ul: React.CSSProperties = { paddingLeft: 22, display: "flex", flexDirection: "column", gap: 8 };

export default function RefundPage() {
  return (
    <LegalPage eyebrow="TenderIntel · юридична інформація" title="Умови повернення коштів" updated="6 вересня 2026">
      <div
        style={{
          background: "#EFF9F3",
          border: `1px solid ${GREEN}`,
          borderRadius: 12,
          padding: "20px 24px",
          marginBottom: 32,
          fontSize: 15,
        }}
      >
        <b>Коротко:</b> зараз TenderIntel не приймає оплату — весь функціонал доступний на безкоштовному тарифі Basic.
        Платити поки нема за що, тому й повертати поки нема чого.
      </div>

      <h2 style={h2}>1. Поточний статус</h2>
      <p>
        На момент публікації цієї сторінки платні тарифи (Pro, Enterprise) ще не запущені в продаж — оплата з
        користувачів не стягується. Ця сторінка буде оновлена конкретними умовами повернення коштів до того, як буде
        прийнято першу оплату.
      </p>

      <h2 style={h2}>2. Якою буде політика повернення після запуску платних тарифів</h2>
      <p>Орієнтовні принципи, які закладемо в основу (фінальна редакція публікується тут заздалегідь):</p>
      <ul style={ul}>
        <li>Право відмовитись від підписки протягом 14 днів з моменту першої оплати з поверненням повної суми, якщо оплачений функціонал використовувався мінімально;</li>
        <li>При скасуванні підписки після 14-денного періоду — доступ до оплаченого функціоналу зберігається до кінця оплаченого періоду, без автоматичного повернення за невикористаний залишок;</li>
        <li>Повне повернення коштів у разі технічного збою з боку сервісу, через який оплачений функціонал був недоступний тривалий час;</li>
        <li>Запити на повернення розглядаються протягом 5 робочих днів.</li>
      </ul>

      <h2 style={h2}>3. Як звернутись</h2>
      <p>
        З будь-яким питанням щодо оплати чи повернення коштів — пишіть на{" "}
        <a href="mailto:vladlysun01@gmail.com" style={{ color: GREEN }}>vladlysun01@gmail.com</a>.
      </p>
    </LegalPage>
  );
}
