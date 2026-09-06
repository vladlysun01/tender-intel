"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

const WHITE = "#FFFFFF";
const BLACK = "#0A0A0A";
const GRAY_100 = "#F3F3F1";
const INK = "#1C1B1A";
const MUTED = "#87877F";
const GREEN = "#1F7A4D";
const GREEN_LIGHT = "#3FAE7A";
const LINE = "#E4E3DF";

export default function LandingPage() {
  const [tenderCount, setTenderCount] = useState<number | null>(null);

  useEffect(() => {
    supabase
      .from("tenders")
      .select("*", { count: "exact", head: true })
      .then(({ count }) => setTenderCount(count ?? null));
  }, []);

  return (
    <div>
      {/* NAV — окрема, без посилань всередину застосунку, лише CTA */}
      <nav
        style={{
          position: "sticky",
          top: 0,
          zIndex: 50,
          background: "rgba(255,255,255,0.85)",
          backdropFilter: "blur(12px)",
          borderBottom: `1px solid ${LINE}`,
          padding: "20px 32px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <span style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 19 }}>TenderIntel</span>
        <a
          href="/dashboard"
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
          Відкрити застосунок →
        </a>
      </nav>

      {/* HERO */}
      <div style={{ padding: "110px 32px 70px", maxWidth: 1100, margin: "0 auto" }}>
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
        <p style={{ marginTop: 24, fontSize: 19, color: MUTED, maxWidth: 540, lineHeight: 1.7, fontWeight: 300 }}>
          TenderIntel читає Prozorro за тебе — і показує лише те, що варте твоєї уваги: нові тендери,
          аналітику замовників, досьє конкурентів і AI-чернетку заявки.
        </p>
        <div style={{ marginTop: 34, display: "flex", gap: 24, alignItems: "center" }}>
          <a
            href="/dashboard"
            style={{ background: BLACK, color: WHITE, padding: "15px 30px", borderRadius: 100, fontSize: 15, fontWeight: 500, textDecoration: "none" }}
          >
            Почати безкоштовно
          </a>
        </div>

        <div style={{ marginTop: 90 }}>
          <div style={{ fontWeight: 100, fontSize: "clamp(64px, 12vw, 160px)", letterSpacing: -3, lineHeight: 1 }}>
            {tenderCount !== null ? tenderCount.toLocaleString("uk-UA") : "…"}
          </div>
          <div style={{ fontSize: 14, color: MUTED, textTransform: "uppercase", letterSpacing: 2, marginTop: 10 }}>
            тендерів вже в базі
          </div>
        </div>
      </div>

      {/* СІРА СЕКЦІЯ */}
      <section style={{ background: GRAY_100, borderTop: `1px solid ${LINE}`, padding: "100px 32px" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 40 }}>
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
            Кожного дня на Prozorro публікуються тисячі тендерів. Фільтруй за категорією, регіоном і бюджетом,
            шукай за ключовим словом і зберігай найцікавіші в обране — залишається тільки те, що дійсно варте заявки.
          </p>
        </div>
      </section>

      {/* ЧОРНА СЕКЦІЯ */}
      <section
        style={{
          background: `radial-gradient(ellipse 900px 500px at 20% 20%, #0F3A26 0%, transparent 60%),
                       radial-gradient(ellipse 700px 500px at 85% 80%, #12291E 0%, transparent 60%), ${BLACK}`,
          color: WHITE,
          padding: "100px 32px",
        }}
      >
        <div style={{ maxWidth: 1100, margin: "0 auto" }}>
          <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN_LIGHT, fontWeight: 500, marginBottom: 20 }}>
            Живі показники
          </div>
          <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(26px, 4vw, 42px)", marginBottom: 60, color: WHITE }}>
            Аналітика на реальній історії тендерів, не здогадки
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 24 }}>
            {[
              { n: "Аналітика замовника", d: "скільки переможців, середня знижка, ознаки \"закритого\" тендеру" },
              { n: "Досьє компанії", d: "топ-категорії, улюблені замовники, типова знижка кожного конкурента" },
              { n: "Радар переторгів", d: "тендер, який скоро повториться — ще до офіційної публікації" },
            ].map((f) => (
              <div
                key={f.n}
                style={{
                  background: "rgba(255,255,255,0.06)",
                  backdropFilter: "blur(20px)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: 20,
                  padding: "32px 28px",
                }}
              >
                <div style={{ fontWeight: 500, fontSize: 17, marginBottom: 10 }}>{f.n}</div>
                <div style={{ color: "#B9BDB8", fontSize: 14, lineHeight: 1.6 }}>{f.d}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* СІРА СЕКЦІЯ 2 — AI-диференціатор */}
      <section style={{ background: GRAY_100, padding: "100px 32px" }}>
        <div style={{ maxWidth: 1100, margin: "0 auto" }}>
          <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 20 }}>
            Розділ другий
          </div>
          <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(26px, 3.5vw, 38px)", marginBottom: 40, maxWidth: 640 }}>
            AI-чернетка заявки — крок, якого немає в жодного конкурента
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 24 }}>
            <div
              style={{
                background: "rgba(255,255,255,0.6)",
                backdropFilter: "blur(24px)",
                border: "1px solid rgba(0,0,0,0.06)",
                borderRadius: 20,
                padding: 36,
              }}
            >
              <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 20, marginBottom: 12 }}>Інші дають дані</div>
              <div style={{ color: MUTED, fontSize: 15, lineHeight: 1.6 }}>
                YouControl, Clarity, zakupki.pro — усі показують інформацію про тендер і зупиняються.
              </div>
            </div>
            <div
              style={{
                background: "rgba(255,255,255,0.6)",
                backdropFilter: "blur(24px)",
                border: "1px solid rgba(0,0,0,0.06)",
                borderRadius: 20,
                padding: 36,
              }}
            >
              <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 20, marginBottom: 12 }}>Ми готуємо заявку</div>
              <div style={{ color: MUTED, fontSize: 15, lineHeight: 1.6 }}>
                AI читає технічне завдання тендеру і одразу генерує чернетку технічної пропозиції.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ФІНАЛЬНИЙ CTA */}
      <section style={{ background: BLACK, color: WHITE, textAlign: "center", padding: "150px 24px", position: "relative", overflow: "hidden" }}>
        <div
          style={{
            position: "absolute",
            width: 800,
            height: 800,
            borderRadius: "50%",
            background: `radial-gradient(circle, rgba(31,122,77,0.3), transparent 70%)`,
            top: -300,
            left: "50%",
            transform: "translateX(-50%)",
          }}
        />
        <div style={{ position: "relative" }}>
          <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(30px, 5.5vw, 52px)", marginBottom: 32, letterSpacing: -0.5 }}>
            Твій наступний тендер
            <br />
            вже чекає.
          </div>
          <a
            href="/dashboard"
            style={{ background: WHITE, color: BLACK, padding: "15px 32px", borderRadius: 100, fontSize: 15, fontWeight: 600, textDecoration: "none" }}
          >
            Відкрити застосунок
          </a>
        </div>
      </section>

      <footer style={{ padding: "32px", borderTop: `1px solid ${LINE}`, color: MUTED, fontSize: 13, textAlign: "center", background: GRAY_100 }}>
        TenderIntel · дані Prozorro, оновлення в реальному часі
      </footer>
    </div>
  );
}
