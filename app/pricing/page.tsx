import type { Metadata } from "next";
import Link from "next/link";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_100 = "#F3F3F1";
const INK = "#1C1B1A";
const WHITE = "#FFFFFF";
const BLACK = "#0A0A0A";

export const metadata: Metadata = {
  title: "Тарифи",
  description:
    "Тарифи TenderIntel: безкоштовний перегляд тендерів і аналітики, Pro-підписка з необмеженими AI-діями (899 ₴/міс), Enterprise API для інтеграції даних у власні системи.",
  alternates: { canonical: "/pricing" },
};

const API_TIERS = [
  { tier: "Basic", limit: "200 запитів/добу", note: "спробувати інтеграцію" },
  { tier: "Pro", limit: "2 000 запитів/добу", note: "для регулярного використання" },
  { tier: "Enterprise", limit: "без практичних обмежень", note: "для продуктів на наших даних" },
];

function Check() {
  return (
    <span style={{ color: GREEN, marginRight: 8, fontWeight: 700 }}>✓</span>
  );
}

export default function PricingPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: "TenderIntel",
    description: "Моніторинг та AI-аналітика державних закупівель Prozorro.",
    offers: [
      { "@type": "Offer", name: "Basic", price: "0", priceCurrency: "UAH" },
      { "@type": "Offer", name: "Pro", price: "899", priceCurrency: "UAH", priceValidUntil: "2027-12-31" },
    ],
  };

  return (
    <div style={{ background: WHITE, color: INK, fontFamily: "'Inter', sans-serif" }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <header style={{ borderBottom: `1px solid ${LINE}`, padding: "20px 5vw" }}>
        <Link href="/" style={{ display: "flex", alignItems: "center", gap: 10, color: INK, textDecoration: "none", fontWeight: 700, fontSize: 18 }}>
          <span style={{ width: 10, height: 10, borderRadius: "50%", background: GREEN, display: "inline-block" }} />
          TenderIntel
        </Link>
      </header>

      <div style={{ maxWidth: 1100, margin: "0 auto", padding: "80px 32px 40px", textAlign: "center" }}>
        <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 20 }}>
          Тарифи
        </div>
        <h1 style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(30px, 4.5vw, 48px)", marginBottom: 16 }}>
          Дані безкоштовно. AI — за передплатою.
        </h1>
        <p style={{ color: MUTED, fontSize: 16, maxWidth: 560, margin: "0 auto" }}>
          Пошук тендерів, аналітика замовників і конкурентів лишаються безкоштовними назавжди — платиш лише за
          необмежене використання AI-фіч або за прямий доступ до даних через API.
        </p>
      </div>

      {/* Basic / Pro */}
      <div style={{ maxWidth: 900, margin: "0 auto", padding: "20px 32px 80px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
        <div style={{ border: `1px solid ${LINE}`, borderRadius: 24, padding: "36px 32px" }}>
          <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 22, marginBottom: 4 }}>Basic</div>
          <div style={{ color: MUTED, fontSize: 14, marginBottom: 20 }}>Для будь-кого, хто шукає тендери</div>
          <div style={{ fontSize: 36, fontWeight: 700, marginBottom: 24 }}>0 ₴</div>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, fontSize: 14.5, lineHeight: 2.1 }}>
            <li><Check />Пошук і фільтри по тендерах Prozorro</li>
            <li><Check />Аналітика замовників і компаній</li>
            <li><Check />Радар переторгів, тренди цін</li>
            <li><Check />Калькулятор рентабельності</li>
            <li><Check />Bid Pipeline (канбан-дошка)</li>
            <li><Check />5 безкоштовних AI-дій на добу</li>
          </ul>
          <Link
            href="/login"
            style={{ display: "block", textAlign: "center", marginTop: 28, padding: "13px", borderRadius: 100, border: `1px solid ${LINE}`, color: INK, textDecoration: "none", fontWeight: 600, fontSize: 14 }}
          >
            Почати безкоштовно
          </Link>
        </div>

        <div style={{ background: BLACK, color: WHITE, borderRadius: 24, padding: "36px 32px", position: "relative" }}>
          <span style={{ position: "absolute", top: -12, left: 32, background: GREEN, color: WHITE, fontSize: 11, fontWeight: 700, padding: "4px 12px", borderRadius: 100, textTransform: "uppercase", letterSpacing: 0.5 }}>
            Найпопулярніший
          </span>
          <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 22, marginBottom: 4 }}>Pro</div>
          <div style={{ color: "#B9BDB8", fontSize: 14, marginBottom: 20 }}>Для тих, хто регулярно подається на тендери</div>
          <div style={{ fontSize: 36, fontWeight: 700, marginBottom: 24 }}>899 ₴<span style={{ fontSize: 15, color: "#B9BDB8", fontWeight: 400 }}> / міс</span></div>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, fontSize: 14.5, lineHeight: 2.1 }}>
            <li><Check />Усе з Basic</li>
            <li><Check /><b>Необмежені</b> AI-чернетки заявок</li>
            <li><Check /><b>Необмежений</b> AI-аналіз документів</li>
            <li><Check /><b>Необмежений</b> чат з AI по тендеру</li>
            <li><Check />Пріоритетна підтримка</li>
          </ul>
          <Link
            href="/account"
            style={{ display: "block", textAlign: "center", marginTop: 28, padding: "13px", borderRadius: 100, background: GREEN, color: WHITE, textDecoration: "none", fontWeight: 700, fontSize: 14 }}
          >
            Перейти на Pro
          </Link>
        </div>
      </div>

      {/* Enterprise API */}
      <div style={{ background: GRAY_100, padding: "80px 32px" }}>
        <div style={{ maxWidth: 900, margin: "0 auto" }}>
          <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16, textAlign: "center" }}>
            Enterprise API
          </div>
          <h2 style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(24px, 3vw, 32px)", textAlign: "center", marginBottom: 12 }}>
            Дані напряму у вашу систему
          </h2>
          <p style={{ color: MUTED, fontSize: 15, textAlign: "center", maxWidth: 560, margin: "0 auto 40px" }}>
            Той самий структурований масив тендерів і компаній — через REST API з заголовком X-API-Key, без браузера.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 16 }}>
            {API_TIERS.map((t) => (
              <div key={t.tier} style={{ background: WHITE, border: `1px solid ${LINE}`, borderRadius: 16, padding: 24 }}>
                <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 18, marginBottom: 6 }}>{t.tier}</div>
                <div style={{ color: GREEN, fontWeight: 600, fontSize: 14, marginBottom: 8 }}>{t.limit}</div>
                <div style={{ color: MUTED, fontSize: 13 }}>{t.note}</div>
              </div>
            ))}
          </div>
          <p style={{ color: MUTED, fontSize: 13, textAlign: "center", marginTop: 20 }}>
            Тариф і ключ доступу узгоджуються персонально — self-service підключення на черзі.
          </p>
          <div style={{ textAlign: "center", marginTop: 20 }}>
            <a
              href="/#api"
              style={{ display: "inline-block", padding: "13px 28px", borderRadius: 100, background: BLACK, color: WHITE, textDecoration: "none", fontWeight: 600, fontSize: 14 }}
            >
              Замовити доступ до API →
            </a>
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 700, margin: "0 auto", padding: "70px 32px" }}>
        <h2 style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 22, marginBottom: 20, textAlign: "center" }}>
          Питання про тарифи
        </h2>
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14.5, marginBottom: 4 }}>Що рахується як "AI-дія"?</div>
            <div style={{ color: MUTED, fontSize: 14, lineHeight: 1.6 }}>
              Генерація чернетки заявки, свіжий (не закешований) AI-аналіз документів тендеру й кожне повідомлення
              в чаті з AI по тендеру. Перегляд уже проаналізованого раніше тендера — безкоштовний, це просто
              читання з кешу.
            </div>
          </div>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14.5, marginBottom: 4 }}>Чи можна скасувати Pro в будь-який момент?</div>
            <div style={{ color: MUTED, fontSize: 14, lineHeight: 1.6 }}>
              Так, підписка щомісячна без довгострокових зобов'язань — керування в особистому кабінеті.
            </div>
          </div>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14.5, marginBottom: 4 }}>Чим API відрізняється від Pro-підписки?</div>
            <div style={{ color: MUTED, fontSize: 14, lineHeight: 1.6 }}>
              Pro — необмежений AI у веб-інтерфейсі для однієї людини. API — структуровані дані тендерів/компаній
              напряму у вашу CRM чи внутрішній сервіс, для команд і продуктів, побудованих на наших даних.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
