"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useReveal, useCountUp, useParallax } from "./animHooks";
import Logo from "./Logo";
import PageviewTracker from "./PageviewTracker";
import { track } from "@/lib/track";

const WHITE = "#FFFFFF";
const BLACK = "#0A0A0A";
const GRAY_100 = "#F3F3F1";
const INK = "#1C1B1A";
const MUTED = "#87877F";
const GREEN = "#1F7A4D";
const GREEN_LIGHT = "#3FAE7A";
const LINE = "#E4E3DF";

// Тінь для світлих карток (на pricing/page.tsx та ж ідея через CARD_SHADOW) —
// щоб виглядали піднятими над поверхнею секції, а не намальованими плоско.
const LIGHT_CARD_SHADOW = "0 22px 44px -22px rgba(15,20,18,0.16), 0 6px 14px -8px rgba(15,20,18,0.07)";

const FEATURE_GROUPS: { group: string; items: { n: string; d: string }[] }[] = [
  {
    group: "Знайти",
    items: [
      { n: "Пошук і фільтри", d: "Категорія, регіон, мінімальна сума, ключове слово в назві — і фільтр \"лише дійсні\", щоб не гортати завершені тендери." },
      { n: "Плани закупівель", d: "Наміри замовників ще ДО офіційної публікації тендеру — окремий Prozorro-реєстр, який мало хто дивиться." },
      { n: "Радар переторгів", d: "Пари замовник + категорія, де закупівлі повторюються регулярно — і термін наступної вже настав чи наближається." },
      { n: "Сповіщення на пошту й у Telegram", d: "Миттєво або тижневим дайджестом на email, чи одразу в Telegram-боті — нові тендери саме за твоїми фільтрами, без ручного гортання щодня." },
    ],
  },
  {
    group: "Оцінити",
    items: [
      { n: "Fit Score", d: "Оцінка шансів на перемогу для кожного тендеру — на основі історії твоїх виграшів у цій категорії й конкуренції." },
      { n: "Рекомендована ціна", d: "Скільки типово пропонують переможці в цій категорії — орієнтир для власної ставки, а не здогадка навмання." },
      { n: "Досьє компанії", d: "Топ-категорії, улюблені замовники, типова знижка кожного конкурента — і порівняння з середнім по категорії." },
      { n: "Динаміка цін", d: "Як змінюється середня вартість тендерів у категорії по місяцях, і скільки їх взагалі публікується." },
      { n: "Аналітика замовника", d: "Скільки переможців було, середня знижка, ознаки \"закритого під одного постачальника\" тендеру." },
    ],
  },
  {
    group: "Підготуватись",
    items: [
      { n: "AI-чернетка заявки", d: "AI читає технічне завдання тендеру (включно зі сканованими PDF) і одразу генерує чернетку технічної пропозиції." },
      { n: "AI-чат по тендеру", d: "Постав запитання про умови тендеру природною мовою — AI відповість на основі реальних документів закупівлі." },
      { n: "Калькулятор прибутку", d: "\"Виграв\" ще не значить \"заробив\": податки, логістика, банківська гарантія і резерв на штрафи — рахуємо чистими." },
      { n: "Особистий кабінет", d: "Збережені тендери й історія всіх AI-чернеток в одному місці — не загубиш, що вже дивився." },
    ],
  },
  {
    group: "Prozorro.Продажі — окреме джерело",
    items: [
      { n: "3D-карта аукціонів", d: "Реальні будівлі на карті підсвічуються кольором лота — приватизація, оренда майна чи землі, продаж. Не список, а візуальний огляд ринку." },
      { n: "Досьє продавця", d: "Історія лотів кожного держоргану, банку-ліквідатора чи комунального підприємства за ЄДРПОУ — скільки виставляли, на яку суму, найчастіший тип." },
      { n: "Радар переторгів", d: "Лоти, що не продались з першого разу — і наскільки знизили ціну на повторному виставку. Реальний сигнал попиту, не здогадка." },
      { n: "Фото й документи лота", d: "Реальні фото об'єкта напряму з Prozorro.Продажі, плюс AI-чат і AI-аналіз документів — той самий принцип, що й для тендерів." },
      { n: "Калькулятор ROI оренди", d: "Орендна плата — це витрата, не дохід: рахуємо чисту дохідність і окупність вкладень окремо від тендерної економіки." },
      { n: "Стеження за ЄДРПОУ", d: "Email, коли обраний продавець чи учасник з'являється в новому лоті — та сама фіча, що стеження за компанією в тендерах." },
    ],
  },
];

const FAQ = [
  {
    q: "Що таке TenderIntel?",
    a: "TenderIntel — сервіс моніторингу й аналітики державних закупівель Prozorro. Він читає відкрите API Prozorro, фільтрує тендери за категорією, регіоном і сумою, рахує аналітику замовників і компаній-конкурентів, прогнозує повторні закупівлі та готує AI-чернетку заявки.",
  },
  {
    q: "Чи безкоштовний TenderIntel?",
    a: "Так, тариф Basic — повністю безкоштовний і включає пошук тендерів, аналітику, радар переторгів, тренди цін і калькулятор рентабельності, а також 5 безкоштовних AI-дій (чернетка заявки, аналіз документів, чат) на добу. Pro (899 ₴/міс) знімає цей ліміт повністю. Повний перелік тарифів — на сторінці /pricing.",
  },
  {
    q: "Звідки беруться дані про тендери?",
    a: "З офіційного публічного API Prozorro (public-api.prozorro.gov.ua) — того самого державного реєстру закупівель, що й на prozorro.gov.ua. TenderIntel не є першоджерелом даних, лише зручнішим інтерфейсом і аналітикою над ними.",
  },
  {
    q: "Що таке Fit Score?",
    a: "Fit Score — оцінка шансів компанії на перемогу в конкретному тендері, розрахована на основі історії її перемог у цій категорії й типової конкуренції на подібних закупівлях. Це статистичний орієнтир, а не гарантія результату.",
  },
  {
    q: "Чи можна автоматично готувати заявку на тендер через AI?",
    a: "TenderIntel генерує AI-чернетку технічної пропозиції на основі документів тендеру — це чернетка для економії часу, яку варто перевірити й доопрацювати перед подачею, а не готовий до відправки документ.",
  },
];

// ---- Reveal: fade+slide-up при появі у в'юпорті — швидко (450мс), один раз ----
function Reveal({
  children,
  delay = 0,
  style,
}: {
  children: React.ReactNode;
  delay?: number;
  style?: React.CSSProperties;
}) {
  const { ref, visible } = useReveal<HTMLDivElement>();
  return (
    <div
      ref={ref}
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? "translateY(0)" : "translateY(18px)",
        transition: `opacity 0.45s cubic-bezier(.16,1,.3,1) ${delay}ms, transform 0.45s cubic-bezier(.16,1,.3,1) ${delay}ms`,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

function FaqItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ borderBottom: `1px solid ${LINE}` }}>
      <button
        onClick={() => setOpen((v) => !v)}
        style={{
          width: "100%",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 16,
          background: "none",
          border: "none",
          textAlign: "left",
          cursor: "pointer",
          padding: "22px 0",
          fontFamily: "'Inter', sans-serif",
        }}
      >
        <span style={{ fontWeight: 500, fontSize: 16.5, color: INK }}>{q}</span>
        <span
          style={{
            flexShrink: 0,
            width: 22,
            height: 22,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: GREEN,
            fontSize: 18,
            lineHeight: 1,
            transition: "transform 0.25s cubic-bezier(.16,1,.3,1)",
            transform: open ? "rotate(45deg)" : "rotate(0deg)",
          }}
        >
          +
        </span>
      </button>
      <div className={`faq-answer ${open ? "open" : ""}`}>
        <div className="faq-answer-inner">
          <p style={{ color: MUTED, fontSize: 15, lineHeight: 1.7, margin: 0, paddingBottom: 22, maxWidth: 680 }}>{a}</p>
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  const [tenderCount, setTenderCount] = useState<number | null>(null);
  const [saleLotCount, setSaleLotCount] = useState<number | null>(null);
  const heroCount = useCountUp(tenderCount, 900);
  const saleHeroCount = useCountUp(saleLotCount, 900);
  const blobRefA = useParallax<HTMLDivElement>(0.1);
  const blobRefB = useParallax<HTMLDivElement>(-0.06);
  const ctaBlobRef = useParallax<HTMLDivElement>(0.12);

  const [apiCompany, setApiCompany] = useState("");
  const [apiContact, setApiContact] = useState("");
  const [apiEmail, setApiEmail] = useState("");
  const [apiVolume, setApiVolume] = useState("");
  const [apiStatus, setApiStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function submitApiLead(e: React.FormEvent) {
    e.preventDefault();
    setApiStatus("sending");
    try {
      const res = await fetch("/api/api-leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyName: apiCompany, contactName: apiContact, email: apiEmail, expectedVolume: apiVolume }),
      });
      if (!res.ok) throw new Error();
      setApiStatus("sent");
      setApiCompany("");
      setApiContact("");
      setApiEmail("");
      setApiVolume("");
    } catch {
      setApiStatus("error");
    }
  }

  // Реферальна програма: захоплюємо ?ref=CODE у cookie на 30 днів —
  // window.location.search напряму (не useSearchParams()), щоб не
  // тягнути Suspense-обгортку на весь лендінг заради одного параметра.
  // Читається пізніше в /login при вході (onAuthStateChange SIGNED_IN).
  useEffect(() => {
    const ref = new URLSearchParams(window.location.search).get("ref");
    if (ref) document.cookie = `ti_ref=${encodeURIComponent(ref)}; path=/; max-age=${60 * 60 * 24 * 30}`;
  }, []);

  useEffect(() => {
    // count: "estimated" (2026-09-25, реальний баг) — "exact" на обидві
    // таблиці без фільтрів = COUNT(*) по 130К+ рядків, 3.4-9.3с напряму
    // до бази, стабільно впирається в timeout PostgREST — цифри на
    // лендінгу (перше, що бачить будь-який відвідувач) могли просто не
    // з'явитись. estimated бере статистику з pg_class — миттєво.
    supabase
      .from("tenders")
      .select("*", { count: "estimated", head: true })
      .then(({ count }) => setTenderCount(count ?? null));
    supabase
      .from("sale_lots")
      .select("*", { count: "estimated", head: true })
      .then(({ count }) => setSaleLotCount(count ?? null));
  }, []);

  // Та сама анімована лінія, що в Nav.tsx (авторизований застосунок) — тут
  // немає списку пунктів меню поруч з лого, тому за орієнтир береться сам
  // логотип: лінія закінчується там, де він закінчується.
  const landingNavRef = useRef<HTMLElement>(null);
  const landingLogoRef = useRef<HTMLSpanElement>(null);
  const [landingLineLeft, setLandingLineLeft] = useState(130);
  const [landingLineIn, setLandingLineIn] = useState(false);

  useEffect(() => {
    function measure() {
      if (landingNavRef.current && landingLogoRef.current) {
        // +22px — трохи повітря між лого й лінією, впритул виглядало задушено
        setLandingLineLeft(
          landingLogoRef.current.getBoundingClientRect().right - landingNavRef.current.getBoundingClientRect().left + 22
        );
      }
    }
    measure();
    window.addEventListener("resize", measure);
    const raf = requestAnimationFrame(() => setLandingLineIn(true));
    return () => {
      window.removeEventListener("resize", measure);
      cancelAnimationFrame(raf);
    };
  }, []);

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "SoftwareApplication",
        name: "TenderIntel",
        applicationCategory: "BusinessApplication",
        operatingSystem: "Web",
        description:
          "Моніторинг та AI-аналітика державних закупівель Prozorro та аукціонів Prozorro.Продажі: пошук тендерів і лотів продажу/оренди майна, 3D-карта аукціонів, аналітика замовників і компаній, радар переторгів, динаміка цін, AI-чернетка заявки.",
        // featureList — за порадою користувача 2026-09-21 (структуровані
        // дані для ШІ-моделей: тип сторінки, ціна, функції) — щоб AI-пошук
        // (ChatGPT, Perplexity) міг одразу перелічити наші реальні
        // функції, а не вгадувати з опису.
        featureList: [
          "AI-чернетка тендерної заявки",
          "Ризик-сигнали учасників (єдиний претендент, спільна адреса реєстрації, банкрутство)",
          "Радар переторгів",
          "3D-карта аукціонів Prozorro.Продажі",
          "Досьє компаній: історія участі, перемоги, ЄДР",
          "API для тендерів, компаній і лотів продажу",
        ],
        offers: { "@type": "Offer", price: "0", priceCurrency: "UAH" },
        url: "https://www.tender-intel.com",
      },
      {
        "@type": "FAQPage",
        mainEntity: FAQ.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a },
        })),
      },
    ],
  };

  return (
    <div>
      <PageviewTracker />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* На вузькому екрані кнопка "Відкрити застосунок" (довгий текст,
          padding 12/26) розтягувалась на два рядки й виглядала непропорційно
          великою поруч з логотипом — тому окремі компактні стилі для мобілки. */}
      <style>{`
        .landing-cta { white-space: nowrap; display: inline-flex; align-items: center; gap: 6px; }
        .landing-cta .cta-short { display: none; }
        .landing-nav-line { transition: transform 1.1s cubic-bezier(0.16, 1, 0.3, 1); }
        @media (prefers-reduced-motion: reduce) {
          .landing-nav-line { transition: none; }
        }
        @media (max-width: 480px) {
          .landing-nav { padding: 14px 20px !important; }
          .landing-cta { padding: 9px 16px !important; font-size: 13px !important; }
          .landing-cta .cta-full { display: none; }
          .landing-cta .cta-short { display: inline; }
        }
      `}</style>

      {/* NAV — окрема, без посилань всередину застосунку, лише CTA */}
      <nav
        ref={landingNavRef}
        className="landing-nav"
        style={{
          position: "sticky",
          top: 0,
          zIndex: 50,
          background: "rgba(255,255,255,0.72)",
          backdropFilter: "blur(16px)",
          WebkitBackdropFilter: "blur(16px)",
          padding: "20px 32px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        {/* Анімована смуга замість суцільного бордера — "виїжджає" справа
            наліво й закінчується біля логотипу (немає сусіднього списку
            посилань, як в авторизованому Nav, тому орієнтир — сам лого). */}
        <div
          aria-hidden
          className="landing-nav-line"
          style={{
            position: "absolute",
            left: landingLineLeft,
            right: 0,
            bottom: 0,
            height: 2,
            background: GREEN,
            transformOrigin: "right center",
            transform: landingLineIn ? "scaleX(1)" : "scaleX(0)",
          }}
        />
        <span ref={landingLogoRef} style={{ display: "flex", alignItems: "flex-end", marginBottom: -19, position: "relative", zIndex: 1 }}>
          <Logo size="nav" />
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
          <a href="/pricing" onClick={() => track("cta_click", { label: "nav_pricing" })} style={{ color: INK, fontSize: 14.5, textDecoration: "none" }}>Тарифи</a>
          <a href="/news" style={{ color: INK, fontSize: 14.5, textDecoration: "none" }}>Новини</a>
          <a
            href="/desk"
            onClick={() => track("cta_click", { label: "nav_open_app" })}
            className="landing-cta btn-pop"
          style={{
            background: BLACK,
            color: WHITE,
            padding: "12px 26px",
            borderRadius: 100,
            fontSize: 14,
            fontWeight: 500,
            textDecoration: "none",
          }}
        >
          <span className="cta-full">Відкрити застосунок</span>
          <span className="cta-short">Застосунок</span>
          <span>→</span>
          </a>
        </div>
      </nav>

      {/* HERO */}
      <div className="page-pad" style={{ padding: "110px 32px 70px", maxWidth: 1100, margin: "0 auto" }}>
        <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 26 }}>
          Моніторинг держзакупівель Prozorro
        </div>
        <h1
          style={{
            fontFamily: "'Fraunces', serif",
            fontWeight: 500,
            fontSize: "clamp(38px, 6.5vw, 78px)",
            lineHeight: 1.1,
            maxWidth: 860,
            letterSpacing: -0.5,
            margin: 0,
          }}
        >
          Тендер, який ти шукав, вже опубліковано.
        </h1>
        <p style={{ marginTop: 24, fontSize: 19, color: MUTED, maxWidth: 560, lineHeight: 1.7, fontWeight: 300 }}>
          TenderIntel щодня читає всі тендери Prozorro за тебе — і показує лише те, що варте твоєї уваги: нові
          закупівлі за твоїми фільтрами, аналітику замовників і конкурентів, прогноз переторгів, оцінку шансів на
          перемогу (Fit Score) і готову AI-чернетку заявки.
        </p>
        <div style={{ marginTop: 34, display: "flex", gap: 24, alignItems: "center" }}>
          <a
            href="/desk"
            onClick={() => track("cta_click", { label: "hero_start_free" })}
            className="btn-pop"
            style={{ background: BLACK, color: WHITE, padding: "15px 30px", borderRadius: 100, fontSize: 15, fontWeight: 500, textDecoration: "none" }}
          >
            Почати безкоштовно
          </a>
          <a
            href="/sales/map"
            onClick={() => track("cta_click", { label: "hero_view_map" })}
            style={{ color: GREEN, fontSize: 15, fontWeight: 500, textDecoration: "none" }}
          >
            🗺 Дивитись карту аукціонів →
          </a>
        </div>

        <div style={{ marginTop: 90, display: "flex", flexWrap: "wrap", gap: "24px 64px" }}>
          <div>
            <div style={{ fontWeight: 100, fontSize: "clamp(56px, 9vw, 130px)", letterSpacing: -3, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
              {tenderCount !== null ? heroCount.toLocaleString("uk-UA") : "…"}
            </div>
            <div style={{ fontSize: 14, color: MUTED, textTransform: "uppercase", letterSpacing: 2, marginTop: 10 }}>
              тендерів вже в базі
            </div>
          </div>
          <div>
            <div style={{ fontWeight: 100, fontSize: "clamp(56px, 9vw, 130px)", letterSpacing: -3, lineHeight: 1, fontVariantNumeric: "tabular-nums", color: GREEN }}>
              {saleLotCount !== null ? saleHeroCount.toLocaleString("uk-UA") : "…"}
            </div>
            <div style={{ fontSize: 14, color: MUTED, textTransform: "uppercase", letterSpacing: 2, marginTop: 10 }}>
              лотів Prozorro.Продажі
            </div>
          </div>
        </div>
      </div>

      {/* СІРА СЕКЦІЯ */}
      <section className="page-pad" style={{ background: GRAY_100, borderTop: `1px solid ${LINE}`, padding: "100px 32px" }}>
        <Reveal style={{ maxWidth: 1100, margin: "0 auto", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 40 }}>
          <div>
            <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 20 }}>
              Розділ перший
            </div>
            <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(26px, 3.5vw, 38px)", lineHeight: 1.25 }}>
              Не читай усе.
              <br />
              Читай лише своє.
            </div>
          </div>
          <p style={{ fontSize: 17, color: MUTED, lineHeight: 1.75, fontWeight: 300, marginTop: 4 }}>
            Щодня на Prozorro публікуються тисячі нових тендерів державних закупівель. TenderIntel фільтрує їх за
            категорією (CPV), регіоном і бюджетом, шукає за ключовим словом у назві й дозволяє зберігати найцікавіші в
            обране — залишається тільки те, що дійсно варте заявки. Підпишись на сповіщення за своїми фільтрами —
            на email або одразу в{" "}
            <a href="https://t.me/tender_intel_newsBot" target="_blank" rel="noreferrer" style={{ color: GREEN }}>
              Telegram-боті
            </a>{" "}
            — і дізнавайся про нові тендери держзакупівель першим, а не через тиждень після дедлайну.
          </p>
        </Reveal>
      </section>

      {/* ПОВНИЙ ФУНКЦІОНАЛ */}
      <section className="page-pad" style={{ padding: "100px 32px" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto" }}>
          <Reveal>
            <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 20 }}>
              Що вміє TenderIntel
            </div>
            <h2 style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(26px, 3.5vw, 40px)", marginBottom: 56, maxWidth: 720 }}>
              Від пошуку тендеру до готової заявки — в одному сервісі
            </h2>
          </Reveal>

          {FEATURE_GROUPS.map((g) => (
            <div key={g.group} style={{ marginBottom: 48 }}>
              <Reveal>
                <div style={{ fontSize: 13, fontWeight: 600, color: "#1C1B1A", marginBottom: 20, paddingBottom: 12, borderBottom: `2px solid ${GREEN}`, display: "inline-block" }}>
                  {g.group}
                </div>
              </Reveal>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 24 }}>
                {g.items.map((f, i) => (
                  <Reveal key={f.n} delay={i * 40}>
                    <div className="card-lift" style={{ padding: 4 }}>
                      <div style={{ fontWeight: 500, fontSize: 16, marginBottom: 8 }}>{f.n}</div>
                      <div style={{ color: MUTED, fontSize: 14, lineHeight: 1.65 }}>{f.d}</div>
                    </div>
                  </Reveal>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* PROZORRO.ПРОДАЖІ — окрема візуальна секція, не просто рядок у
          переліку фіч: другий продукт всередині TenderIntel, вартий
          власного "розділу" на лендінгу. Той самий чорний фон + зелене
          світіння, що й у "Живі показники" нижче (узгоджено з користувачем
          2026-09-18 — щоб дві "продуктові" секції читались як одна сімʼя
          глибоких темних блоків, а не темна+зелена впереміш). Оскільки
          тепер обидві сусідні секції чорні — між ними додано білий місток
          нижче, інакше вони злились би у суцільну темну масу без явної межі. */}
      <section className="page-pad" style={{ position: "relative", overflow: "hidden", background: BLACK, color: WHITE, padding: "100px 32px" }}>
        <div
          style={{
            position: "absolute",
            width: 800,
            height: 480,
            top: "-8%",
            right: "5%",
            background: "radial-gradient(ellipse, #12291E 0%, transparent 65%)",
            pointerEvents: "none",
          }}
        />
        <div style={{ maxWidth: 1100, margin: "0 auto", position: "relative" }}>
          <Reveal>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 24, marginBottom: 56 }}>
              <div>
                <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN_LIGHT, fontWeight: 500, marginBottom: 20 }}>
                  Другий продукт усередині TenderIntel
                </div>
                <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(28px, 4vw, 46px)", lineHeight: 1.2, maxWidth: 620 }}>
                  Не лише тендери. Ще й держмайно на продаж і в оренду.
                </div>
              </div>
              <a
                href="/sales/map"
                className="btn-pop"
                style={{ background: GREEN, color: WHITE, padding: "14px 28px", borderRadius: 100, fontSize: 14.5, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}
              >
                🗺 Відкрити карту →
              </a>
            </div>
            <p style={{ color: "#B9D4C2", fontSize: 16, lineHeight: 1.75, maxWidth: 700, marginBottom: 56, fontWeight: 300 }}>
              Prozorro.Продажі — окрема від тендерів державна система: приватизація, оренда землі й нерухомості,
              продаж майна банків-банкрутів і залізничних вантажів. TenderIntel читає й цю систему теж — з тією ж
              глибиною аналітики, що й для тендерів, включно з AI.
            </p>
          </Reveal>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 24 }}>
            {[
              { n: "3D-карта аукціонів", d: "Реальні будівлі на карті підсвічуються кольором лота — не список рядків, а візуальний огляд ринку по місту чи регіону." },
              { n: "Радар переторгів", d: "Лоти, що не продались з першого разу, зі зміною ціни між спробами — реальні приклади вже показують падіння ціни на 80-90%." },
              { n: "Досьє продавця", d: "Історія лотів кожного держоргану чи банку-ліквідатора за ЄДРПОУ — скільки виставляли, на яку суму." },
              { n: "Фото й AI по лоту", d: "Реальні фото об'єкта напряму з Prozorro.Продажі, AI-чат і AI-аналіз документів — те саме, що й для тендерів." },
            ].map((f, i) => (
              <Reveal key={f.n} delay={i * 60}>
                <div
                  className="card-lift"
                  style={{
                    background: "rgba(255,255,255,0.06)",
                    backdropFilter: "blur(20px)",
                    border: "1px solid rgba(255,255,255,0.12)",
                    borderRadius: 20,
                    padding: "28px 24px",
                    height: "100%",
                    boxSizing: "border-box",
                  }}
                >
                  <div style={{ fontWeight: 500, fontSize: 16.5, marginBottom: 10 }}>{f.n}</div>
                  <div style={{ color: "#B9D4C2", fontSize: 13.5, lineHeight: 1.6 }}>{f.d}</div>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* БІЛИЙ МІСТОК — розділяє дві чорні секції (Prozorro.Продажі й Живі
          показники), щоб вони не зливались у суцільний темний блок без
          видимої межі (за проханням користувача 2026-09-18). */}
      <section className="page-pad" style={{ background: WHITE, padding: "64px 32px", borderTop: `1px solid ${LINE}`, borderBottom: `1px solid ${LINE}` }}>
        <Reveal style={{ maxWidth: 1100, margin: "0 auto", textAlign: "center" }}>
          <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
            Одна система, два джерела
          </div>
          <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(22px, 3vw, 30px)", color: INK, maxWidth: 720, margin: "0 auto" }}>
            Тендери й аукціони Prozorro.Продажі — в одному моніторингу, одному кабінеті, одній підписці.
          </div>
        </Reveal>
      </section>

      {/* ЧОРНА СЕКЦІЯ — з паралакс-плямами глибини */}
      <section
        className="page-pad"
        style={{
          position: "relative",
          overflow: "hidden",
          background: BLACK,
          color: WHITE,
          padding: "100px 32px",
        }}
      >
        <div
          ref={blobRefA}
          style={{
            position: "absolute",
            width: 900,
            height: 500,
            top: "10%",
            left: "12%",
            background: "radial-gradient(ellipse, #0F3A26 0%, transparent 65%)",
            pointerEvents: "none",
          }}
        />
        <div
          ref={blobRefB}
          style={{
            position: "absolute",
            width: 700,
            height: 500,
            bottom: "5%",
            right: "8%",
            background: "radial-gradient(ellipse, #12291E 0%, transparent 65%)",
            pointerEvents: "none",
          }}
        />
        <div style={{ maxWidth: 1100, margin: "0 auto", position: "relative" }}>
          <Reveal>
            <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN_LIGHT, fontWeight: 500, marginBottom: 20 }}>
              Живі показники
            </div>
            <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(26px, 4vw, 42px)", marginBottom: 60, color: WHITE }}>
              Аналітика на реальній історії тендерів, не здогадки
            </div>
          </Reveal>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 24 }}>
            {[
              { n: "Аналітика замовника", d: "скільки переможців, середня знижка, ознаки \"закритого\" тендеру" },
              { n: "Досьє компанії", d: "топ-категорії, улюблені замовники, типова знижка кожного конкурента" },
              { n: "Радар переторгів", d: "тендер, який скоро повториться — ще до офіційної публікації" },
            ].map((f, i) => (
              <Reveal key={f.n} delay={i * 60}>
                <div
                  className="card-lift"
                  style={{
                    background: "rgba(255,255,255,0.06)",
                    backdropFilter: "blur(20px)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: 20,
                    padding: "32px 28px",
                    height: "100%",
                    boxSizing: "border-box",
                  }}
                >
                  <div style={{ fontWeight: 500, fontSize: 17, marginBottom: 10 }}>{f.n}</div>
                  <div style={{ color: "#B9BDB8", fontSize: 14, lineHeight: 1.6 }}>{f.d}</div>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* СІРА СЕКЦІЯ 2 — AI-диференціатор */}
      <section className="page-pad" style={{ background: GRAY_100, padding: "100px 32px" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto" }}>
          <Reveal>
            <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 20 }}>
              Розділ другий
            </div>
            <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(26px, 3.5vw, 38px)", marginBottom: 40, maxWidth: 640 }}>
              AI-чернетка заявки — крок, якого немає в жодного конкурента
            </div>
          </Reveal>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 24 }}>
            <Reveal>
              <div
                className="card-lift"
                style={{
                  background: "rgba(255,255,255,0.6)",
                  backdropFilter: "blur(24px)",
                  border: "1px solid rgba(0,0,0,0.06)",
                  borderRadius: 20,
                  padding: 36,
                  height: "100%",
                  boxSizing: "border-box",
                  boxShadow: LIGHT_CARD_SHADOW,
                }}
              >
                <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 20, marginBottom: 12 }}>Інші дають дані</div>
                <div style={{ color: MUTED, fontSize: 15, lineHeight: 1.6 }}>
                  YouControl, Clarity, zakupki.pro — усі показують інформацію про тендер і зупиняються.
                </div>
              </div>
            </Reveal>
            <Reveal delay={60}>
              <div
                className="card-lift"
                style={{
                  background: "rgba(255,255,255,0.6)",
                  backdropFilter: "blur(24px)",
                  border: "1px solid rgba(0,0,0,0.06)",
                  borderRadius: 20,
                  padding: 36,
                  height: "100%",
                  boxSizing: "border-box",
                  boxShadow: LIGHT_CARD_SHADOW,
                }}
              >
                <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 20, marginBottom: 12 }}>Ми готуємо заявку</div>
                <div style={{ color: MUTED, fontSize: 15, lineHeight: 1.6 }}>
                  AI читає технічне завдання тендеру (навіть скановані PDF) і одразу генерує чернетку технічної
                  пропозиції, а в чаті відповідає на запитання про умови закупівлі.
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* РОЗДІЛ ТРЕТІЙ — Enterprise API, окремий канал монетизації поза
          самим сайтом: для команд, яким потрібні структуровані дані
          тендерів/компаній у власній системі, а не в браузері. id — щоб
          /pricing могла лінкувати сюди напряму (кнопка "Замовити API"). */}
      <section id="api" className="page-pad" style={{ padding: "100px 32px" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto" }}>
          <Reveal>
            <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 20 }}>
              Розділ третій
            </div>
            <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(26px, 3.5vw, 38px)", marginBottom: 16, maxWidth: 640 }}>
              API для тих, кому потрібні дані у власній системі
            </div>
            <div style={{ color: MUTED, fontSize: 15.5, lineHeight: 1.7, maxWidth: 640, marginBottom: 48 }}>
              Той самий структурований масив тендерів і компаній, що й на сайті, — напряму у ваш CRM, дашборд чи
              внутрішній сервіс. Один заголовок <code style={{ background: GRAY_100, padding: "1px 6px", borderRadius: 4 }}>X-API-Key</code>, JSON у відповідь.
            </div>
          </Reveal>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 24, marginBottom: 56 }}>
            {[
              { tier: "Basic", limit: "200 запитів/добу", note: "спробувати інтеграцію" },
              { tier: "Pro", limit: "2 000 запитів/добу", note: "для регулярного використання" },
              { tier: "Enterprise", limit: "без практичних обмежень", note: "для продуктів на наших даних" },
            ].map((t, i) => (
              <Reveal key={t.tier} delay={i * 60}>
                <div
                  className="card-lift"
                  style={{ border: `1px solid ${LINE}`, borderRadius: 20, padding: 32, height: "100%", boxSizing: "border-box", background: WHITE, boxShadow: LIGHT_CARD_SHADOW }}
                >
                  <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 20, marginBottom: 8 }}>{t.tier}</div>
                  <div style={{ color: GREEN, fontWeight: 600, fontSize: 15, marginBottom: 10 }}>{t.limit}</div>
                  <div style={{ color: MUTED, fontSize: 14 }}>{t.note}</div>
                </div>
              </Reveal>
            ))}
          </div>

          <Reveal>
            <div
              style={{
                background: GRAY_100,
                borderRadius: 24,
                padding: "40px 36px",
                maxWidth: 640,
                boxShadow: LIGHT_CARD_SHADOW,
              }}
            >
              {apiStatus === "sent" ? (
                <div style={{ textAlign: "center", padding: "20px 0" }}>
                  <div style={{ fontFamily: "'Fraunces', serif", fontSize: 20, marginBottom: 8 }}>Дякуємо!</div>
                  <div style={{ color: MUTED, fontSize: 14.5 }}>Зв'яжемось найближчим часом і обговоримо тариф та ключ доступу.</div>
                </div>
              ) : (
                <form onSubmit={submitApiLead}>
                  <div style={{ fontWeight: 500, fontSize: 15, marginBottom: 20 }}>Отримати доступ до API</div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginBottom: 12 }}>
                    <input
                      required
                      placeholder="Компанія"
                      value={apiCompany}
                      onChange={(e) => setApiCompany(e.target.value)}
                      style={{ width: "100%", boxSizing: "border-box", padding: "12px 14px", borderRadius: 10, border: `1px solid ${LINE}`, fontSize: 14 }}
                    />
                    <input
                      required
                      placeholder="Контактна особа"
                      value={apiContact}
                      onChange={(e) => setApiContact(e.target.value)}
                      style={{ width: "100%", boxSizing: "border-box", padding: "12px 14px", borderRadius: 10, border: `1px solid ${LINE}`, fontSize: 14 }}
                    />
                  </div>
                  <input
                    required
                    type="email"
                    placeholder="Email"
                    value={apiEmail}
                    onChange={(e) => setApiEmail(e.target.value)}
                    style={{ width: "100%", boxSizing: "border-box", padding: "12px 14px", borderRadius: 10, border: `1px solid ${LINE}`, fontSize: 14, marginBottom: 12 }}
                  />
                  <input
                    placeholder="Очікуваний обсяг запитів (необов'язково)"
                    value={apiVolume}
                    onChange={(e) => setApiVolume(e.target.value)}
                    style={{ width: "100%", boxSizing: "border-box", padding: "12px 14px", borderRadius: 10, border: `1px solid ${LINE}`, fontSize: 14, marginBottom: 16 }}
                  />
                  <button
                    type="submit"
                    disabled={apiStatus === "sending"}
                    className="btn-pop"
                    style={{
                      background: GREEN,
                      color: WHITE,
                      padding: "13px 28px",
                      borderRadius: 100,
                      border: "none",
                      fontSize: 14.5,
                      fontWeight: 600,
                      cursor: apiStatus === "sending" ? "default" : "pointer",
                      opacity: apiStatus === "sending" ? 0.7 : 1,
                    }}
                  >
                    {apiStatus === "sending" ? "Надсилаю…" : "Надіслати заявку"}
                  </button>
                  {apiStatus === "error" && (
                    <div style={{ color: "#B33", fontSize: 13.5, marginTop: 12 }}>Не вдалось надіслати, спробуй ще раз.</div>
                  )}
                </form>
              )}
            </div>
          </Reveal>

          {/* SDK + Chrome-розширення — фаза 4 дашборду 2.0 (roadmap,
              2026-09-24): "додати на лендінг інформацію про сдк та про
              розширення для хрому". SDK-репозиторій публічний і реальний
              (github.com/vladlysun01/tender-intel-sdk); розширення в
              коді готове, але ще НЕ подане в Chrome Web Store — тому тут
              опис і GitHub-код без посилання "встановити", щоб не
              обіцяти мертве посилання. */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 24, marginTop: 56 }}>
            <Reveal>
              <div
                className="card-lift"
                style={{ border: `1px solid ${LINE}`, borderRadius: 20, padding: 32, height: "100%", boxSizing: "border-box", background: WHITE, boxShadow: LIGHT_CARD_SHADOW }}
              >
                <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 19, marginBottom: 10 }}>
                  Відкритий SDK
                </div>
                <div style={{ color: MUTED, fontSize: 14.5, lineHeight: 1.65, marginBottom: 16 }}>
                  Готові приклади коду для Node.js і Python — підключити API до власного скрипта чи сервісу за
                  хвилини, а не читати документацію з нуля.
                </div>
                <a
                  href="https://github.com/vladlysun01/tender-intel-sdk"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: GREEN, fontWeight: 600, fontSize: 14, textDecoration: "none" }}
                >
                  Переглянути на GitHub →
                </a>
              </div>
            </Reveal>

            <Reveal delay={60}>
              <div
                className="card-lift"
                style={{ border: `1px solid ${LINE}`, borderRadius: 20, padding: 32, height: "100%", boxSizing: "border-box", background: WHITE, boxShadow: LIGHT_CARD_SHADOW }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                  <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 19 }}>
                    Розширення для Chrome
                  </div>
                  <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: GREEN, background: GRAY_100, padding: "2px 8px", borderRadius: 100 }}>
                    незабаром
                  </span>
                </div>
                <div style={{ color: MUTED, fontSize: 14.5, lineHeight: 1.65 }}>
                  Просто гортаєш prozorro.gov.ua — а поруч з учасником чи замовником сама зʼявляється мітка ризику
                  (банкрутство, розірвані договори, "закритий" тендер), і банер, якщо категорія збігається з твоєю
                  сферою. Ніякого перемикання вкладок.
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* ФІНАЛЬНИЙ CTA — темний, з паралакс-плямою; FAQ (світлий) іде ПІСЛЯ,
          щоб цей блок не впирався прямо у темний футер */}
      <section style={{ background: BLACK, color: WHITE, textAlign: "center", padding: "150px 24px", position: "relative", overflow: "hidden" }}>
        <div
          ref={ctaBlobRef}
          style={{
            position: "absolute",
            width: 800,
            height: 800,
            borderRadius: "50%",
            background: `radial-gradient(circle, rgba(31,122,77,0.3), transparent 70%)`,
            top: -300,
            left: "50%",
            marginLeft: -400,
          }}
        />
        <Reveal style={{ position: "relative" }}>
          <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(30px, 5.5vw, 52px)", marginBottom: 32, letterSpacing: -0.5 }}>
            Твій наступний тендер
            <br />
            вже чекає.
          </div>
          <a
            href="/desk"
            className="btn-pop"
            style={{ background: WHITE, color: BLACK, padding: "15px 32px", borderRadius: 100, fontSize: 15, fontWeight: 600, textDecoration: "none" }}
          >
            Відкрити застосунок
          </a>
        </Reveal>
      </section>

      {/* FAQ — світлий блок-прошарок між темним CTA і темним футером, для SEO */}
      <section className="page-pad" style={{ padding: "100px 32px" }}>
        <div style={{ maxWidth: 760, margin: "0 auto" }}>
          <Reveal>
            <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 20 }}>
              Питання, які нам ставлять
            </div>
            <h2 style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(24px, 3vw, 32px)", marginBottom: 40 }}>
              Часті запитання
            </h2>
          </Reveal>
          <Reveal delay={80}>
            <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
              {FAQ.map((f, i) => (
                <FaqItem key={i} q={f.q} a={f.a} />
              ))}
            </div>
          </Reveal>
        </div>
      </section>
    </div>
  );
}
