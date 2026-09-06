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
        <b>Коротко:</b> 14 днів з моменту першої оплати — повне повернення коштів за простим запитом, без пояснення причин.
      </div>

      <h2 style={h2}>1. Право на повернення протягом 14 днів</h2>
      <p>
        Якщо після оплати тарифу Pro ви вирішили, що сервіс не підходить — напишіть нам протягом 14 календарних днів
        з дати першої оплати, і ми повернемо повну суму на ту саму картку, якою оплачували. Пояснювати причину не
        обовʼязково.
      </p>

      <h2 style={h2}>2. Після 14 днів</h2>
      <ul style={ul}>
        <li>Скасування автопродовження підписки в будь-який момент зупиняє наступні списання, але не повертає кошти за вже оплачений поточний період — доступ до Pro зберігається до кінця цього періоду;</li>
        <li>Повне повернення коштів — у разі технічного збою з нашого боку, через який оплачений функціонал був недоступний тривалий час;</li>
        <li>Помилкове або дубльоване списання (наприклад, технічний збій платіжної системи) повертається повністю після перевірки.</li>
      </ul>

      <h2 style={h2}>3. Терміни</h2>
      <p>Запити на повернення розглядаються протягом 5 робочих днів; кошти повертаються на картку через WayForPay протягом строків, визначених правилами платіжної системи (зазвичай до 5 банківських днів після схвалення запиту).</p>

      <h2 style={h2}>4. Як звернутись</h2>
      <p>
        З будь-яким питанням щодо оплати чи повернення коштів — звертайтесь через{" "}
        <a href="/contacts" style={{ color: GREEN }}>сторінку контактів</a>.
      </p>
    </LegalPage>
  );
}
