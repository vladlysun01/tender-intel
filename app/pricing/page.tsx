import type { Metadata } from "next";
import Link from "next/link";
import EnterpriseLeadForm from "./EnterpriseLeadForm";
import PricingShell from "./PricingNav";
import PricingCheckoutButton from "./PricingCheckoutButton";
import PageviewTracker from "../PageviewTracker";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const INK = "#1C1B1A";
const WHITE = "#FFFFFF";
const BLACK = "#0A0A0A";

// Спільна тінь для всіх 3 карток тарифів — щоб виглядали піднятими над
// поверхнею, а не намальованими плоско. Два шари (широкий м'який +
// вузький щільніший) — так природніша тінь, ніж один box-shadow.
// Перша спроба (rgba ...,0.24 / ...,0.10) технічно рендерилась, але на
// практиці виявилась заледве помітною (підтвердив користувач 2026-09-19
// після скріншоту, де тінь є, але майже не видно) — підняв непрозорість.
const CARD_SHADOW = "0 32px 60px -20px rgba(15,20,18,0.38), 0 10px 22px -8px rgba(15,20,18,0.20)";

export const metadata: Metadata = {
  title: "Тарифи",
  description:
    "Тарифи TenderIntel: безкоштовний перегляд тендерів і аукціонів Prozorro.Продажі, Pro-підписка з необмеженими AI-діями (899 ₴/міс), Enterprise для команд з повним API (3 900 ₴/міс).",
  alternates: { canonical: "/pricing" },
};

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
      { "@type": "Offer", name: "Enterprise", price: "3900", priceCurrency: "UAH", priceValidUntil: "2027-12-31" },
    ],
  };

  return (
    <PricingShell>
    <div style={{ background: WHITE, color: INK, fontFamily: "'Inter', sans-serif" }}>
      <PageviewTracker />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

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
        {/* 2026-10-01 (запит користувача: "не бачу ніде де на про 7 днів
            безкоштовно") — трайл видавався автоматично при реєстрації, але
            ніде на /pricing про це не було написано, тож ніхто не бачив
            цього стимулу ДО того, як вирішити реєструватись. */}
        <div
          style={{
            display: "inline-flex", alignItems: "center", gap: 8, marginTop: 20, background: "#EFF9F3",
            border: `1px solid ${GREEN}`, borderRadius: 100, padding: "8px 18px", fontSize: 13.5, fontWeight: 600, color: GREEN,
          }}
        >
          🎁 Перші 7 днів Pro — безкоштовно для кожного нового акаунту
        </div>
      </div>

      {/* Basic / Pro / Enterprise — один і той самий тариф покриває і тендери,
          і аукціони Prozorro.Продажі: аудиторія сильно перетинається,
          сегментувати ціну за джерелом даних немає сенсу (узгоджено з
          користувачем 2026-09-18). Enterprise — не "ще один API-тариф
          окремо", а логічна вершина драбини: Pro + повний API + команда
          без обмежень, для тих, хто вже платив би за кілька Pro-місць. */}
      <div style={{ maxWidth: 1140, margin: "0 auto", padding: "20px 32px 80px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 24 }}>
        <div
          style={{
            border: `1px solid ${LINE}`,
            borderRadius: 24,
            padding: "36px 32px",
            background: "linear-gradient(160deg, #FFFFFF 0%, #F4FAF6 60%, #EAF6EF 100%)",
            boxShadow: CARD_SHADOW,
          }}
        >
          <div style={{ fontFamily: "'Italiana', serif", fontWeight: 400, fontSize: 27, letterSpacing: 1, textTransform: "uppercase", marginBottom: 6 }}>Basic</div>
          <div style={{ color: MUTED, fontSize: 14, marginBottom: 20 }}>Для будь-кого, хто шукає тендери чи аукціони</div>
          <div style={{ fontSize: 42, fontWeight: 200, letterSpacing: -0.5, fontVariantNumeric: "tabular-nums", marginBottom: 24 }}>0 ₴</div>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, fontSize: 14.5, lineHeight: 2.1 }}>
            <li><Check />Пошук і фільтри — тендери Prozorro та лоти Prozorro.Продажі</li>
            <li><Check />3D-карта аукціонів, досьє продавців і компаній</li>
            <li><Check />Радар переторгів, тренди цін (обидва джерела)</li>
            <li><Check />Калькулятор рентабельності й ROI оренди</li>
            <li><Check />Bid Pipeline (канбан-дошка)</li>
            <li>
              <Check />5 безкоштовних AI-дій на добу
              <div style={{ color: MUTED, fontSize: 12.5, marginTop: -4, marginLeft: 24 }}>
                на базовій AI-моделі — Pro й Enterprise працюють на новішій Claude
              </div>
            </li>
          </ul>
          <Link
            href="/login"
            style={{ display: "block", textAlign: "center", marginTop: 28, padding: "13px", borderRadius: 100, border: `1px solid ${LINE}`, color: INK, textDecoration: "none", fontWeight: 600, fontSize: 14 }}
          >
            Почати безкоштовно
          </Link>
        </div>

        <div style={{ background: BLACK, color: WHITE, borderRadius: 24, padding: "36px 32px", position: "relative", boxShadow: CARD_SHADOW }}>
          <span style={{ position: "absolute", top: -12, left: 32, background: GREEN, color: WHITE, fontSize: 11, fontWeight: 700, padding: "4px 12px", borderRadius: 100, textTransform: "uppercase", letterSpacing: 0.5 }}>
            Найпопулярніший
          </span>
          <div style={{ fontFamily: "'Italiana', serif", fontWeight: 400, fontSize: 27, letterSpacing: 1, textTransform: "uppercase", marginBottom: 6 }}>Pro</div>
          <div style={{ color: "#B9BDB8", fontSize: 14, marginBottom: 20 }}>Для тих, хто регулярно подається на тендери чи аукціони</div>
          <div style={{ fontSize: 42, fontWeight: 200, letterSpacing: -0.5, fontVariantNumeric: "tabular-nums", marginBottom: 24 }}>899 ₴<span style={{ fontSize: 15, color: "#B9BDB8", fontWeight: 400 }}> / міс</span></div>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, fontSize: 14.5, lineHeight: 2.1 }}>
            <li><Check />Усе з Basic</li>
            <li><Check /><b>Необмежені</b> AI-чернетки заявок</li>
            <li><Check /><b>Необмежений</b> AI-аналіз документів (тендери й лоти)</li>
            <li><Check /><b>Необмежений</b> чат з AI — по тендеру чи лоту</li>
            <li><Check />Claude — новіша й точніша AI-модель, ніж на безкоштовному тарифі</li>
            <li><Check />Пріоритетна підтримка</li>
          </ul>
          <PricingCheckoutButton plan="pro" label="Перейти на Pro" />
        </div>

        {/* Той самий прийом, що на темних секціях лендінгу (app/page.tsx):
            чорна основа + градієнт у темно-зелений + м'яка радіальна
            "пляма" світла в кутку — раніше тут була одна суцільна заливка
            #0F2A1D, і на тлі чорної Pro-картки поруч це виглядало пласко.
            Тінь — на ЗОВНІШНЬОМУ шарі: overflow:hidden (потрібен, щоб
            обрізати "пляму" по заокругленому кутку) обрізає й box-shadow,
            якщо він на тому самому елементі — тому виносимо в окремий шар. */}
        {/* height:100% на обох шарах — інакше grid (align-items:stretch за
            замовчуванням) розтягує тільки ЦЕЙ зовнішній (прозорий) div до
            висоти сусідніх карток, а внутрішній з реальним фоном лишається
            заввишки під свій контент. Після відправки форми лишається
            "білий" простір під карткою (насправді — фон сторінки, видний
            крізь прозорий зовнішній шар) — знайдено користувачем
            2026-09-19 саме після сабміту EnterpriseLeadForm, коли форма
            згортається в короткий "Дякуємо!". */}
        <div style={{ position: "relative", height: "100%", borderRadius: 24, boxShadow: CARD_SHADOW }}>
          <div style={{ position: "relative", height: "100%", overflow: "hidden", borderRadius: 24, background: "linear-gradient(160deg, #0A0A0A 0%, #0F2A1D 60%, #123726 100%)", color: WHITE }}>
            <div
              aria-hidden
              style={{
                position: "absolute",
                width: 280,
                height: 280,
                top: -90,
                right: -70,
                background: "radial-gradient(circle, rgba(63,174,122,0.35) 0%, transparent 70%)",
                pointerEvents: "none",
              }}
            />
            <div style={{ position: "relative", padding: "36px 32px" }}>
              <div style={{ fontFamily: "'Italiana', serif", fontWeight: 400, fontSize: 27, letterSpacing: 1, textTransform: "uppercase", marginBottom: 6 }}>Enterprise</div>
              <div style={{ color: "#9FC7AE", fontSize: 14, marginBottom: 20 }}>Для команд і продуктів на наших даних</div>
              <div style={{ fontSize: 42, fontWeight: 200, letterSpacing: -0.5, fontVariantNumeric: "tabular-nums", marginBottom: 24 }}>3 900 ₴<span style={{ fontSize: 15, color: "#9FC7AE", fontWeight: 400 }}> / міс</span></div>
              <ul style={{ listStyle: "none", padding: 0, margin: 0, fontSize: 14.5, lineHeight: 2.1, marginBottom: 20 }}>
                <li><Check />Усе з Pro</li>
                <li><Check />Команда <b>без обмежень</b> на кількість учасників</li>
                <li><Check />Повний доступ до API (без окремої оплати)</li>
                <li><Check />Спільний Bid Pipeline для всієї команди</li>
                <li><Check />Персональна підтримка й онбординг</li>
              </ul>
              {/* 2026-10-01 (запит користувача: "в тарифі інтерпрайс добав
                  також платіжку... а оплатити людина не може") — раніше тут
                  була лише форма заявки, без способу реально заплатити
                  самостійно. Додано пряму кнопку на /checkout/enterprise
                  (той самий LiqPay-віджет, що й Pro) ПОРЯД із формою — не
                  замість неї, обидва шляхи лишаються. */}
              <Link
                href="/checkout/enterprise"
                className="btn-pop"
                style={{
                  display: "block", textAlign: "center", padding: "13px", borderRadius: 100,
                  background: GREEN, color: WHITE, fontWeight: 700, fontSize: 14, textDecoration: "none", marginBottom: 14,
                }}
              >
                Сплатити Enterprise зараз
              </Link>
              <div style={{ textAlign: "center", color: "#9FC7AE", fontSize: 12.5, margin: "0 0 16px" }}>
                або залиш заявку — обговоримо команду разом
              </div>
              <EnterpriseLeadForm />
            </div>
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
            <div style={{ fontWeight: 600, fontSize: 14.5, marginBottom: 4 }}>Чим Enterprise відрізняється від Pro?</div>
            <div style={{ color: MUTED, fontSize: 14, lineHeight: 1.6 }}>
              Pro — необмежений AI у веб-інтерфейсі для однієї людини. Enterprise додає команду без обмежень на
              кількість учасників і повний доступ до API (структуровані дані тендерів, компаній і лотів Prozorro.Продажі
              напряму у вашу CRM чи внутрішній сервіс) — уже включений, без окремої оплати.
            </div>
          </div>
        </div>
      </div>
    </div>
    </PricingShell>
  );
}
