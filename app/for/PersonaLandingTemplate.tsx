/**
 * app/for/PersonaLandingTemplate.tsx
 *
 * ROADMAP-18, конкурентний аналіз (2026-10-01) — Влучно (vluchno.trade)
 * має 4 окремі лендінги під персони клієнтів (/audience), кожен зі
 * своєю мовою болю. У нас був лише один загальний /pricing без
 * сегментації. Запит користувача: "3 так роби".
 *
 * Один спільний шаблон + 4 тонкі page.tsx з даними персони — замість
 * копіювати верстку в кожен файл. Увесь перелік фіч нижче — РЕАЛЬНІ,
 * уже наявні в продукті (нічого не вигадано заради лендінгу), просто
 * підібрані під біль конкретного сегмента.
 *
 * Серверний компонент (page.tsx лишається async server component із
 * власним metadata) — сам шаблон теж server component, PublicNav
 * усередині вже "use client" і сам розводить AppShell/SiteNav за
 * сесією (той самий підхід, що на /privacy, /terms, /news).
 */

import Link from "next/link";
import PublicNav from "../PublicNav";

const GREEN = "#1F7A4D";
const WHITE = "#FFFFFF";
const BLACK = "#0A0A0A";
const INK = "#1C1B1A";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_100 = "#F3F3F1";

const CARD_SHADOW = "0 22px 44px -22px rgba(15,20,18,0.16), 0 6px 14px -8px rgba(15,20,18,0.07)";

export type PersonaFeature = { n: string; d: string };

export type PersonaContent = {
  eyebrow: string;
  title: string;
  lede: string;
  pains: string[];
  features: PersonaFeature[];
  ctaLabel: string;
};

export default function PersonaLandingTemplate({ eyebrow, title, lede, pains, features, ctaLabel }: PersonaContent) {
  return (
    <PublicNav>
      <div style={{ background: WHITE, color: INK, fontFamily: "'Inter', sans-serif" }}>
        <div style={{ maxWidth: 820, margin: "0 auto", padding: "72px 32px 20px", textAlign: "center" }}>
          <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 20 }}>
            {eyebrow}
          </div>
          <h1 style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(28px, 4.2vw, 44px)", marginBottom: 18, textWrap: "balance" as any }}>
            {title}
          </h1>
          <p style={{ color: MUTED, fontSize: 16.5, maxWidth: 580, margin: "0 auto 32px", lineHeight: 1.65 }}>{lede}</p>
          <Link
            href="/login?mode=signup&redirect=%2Fdesk"
            className="btn-pop"
            style={{ display: "inline-block", background: GREEN, color: WHITE, textDecoration: "none", padding: "14px 30px", borderRadius: 100, fontWeight: 600, fontSize: 15 }}
          >
            {ctaLabel}
          </Link>
        </div>

        <div style={{ maxWidth: 760, margin: "0 auto", padding: "40px 32px 60px" }}>
          <div style={{ background: BLACK, color: WHITE, borderRadius: 20, padding: "32px 32px" }}>
            <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: "#9FC2AE", fontWeight: 500, marginBottom: 16 }}>
              Знайоме?
            </div>
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "flex", flexDirection: "column", gap: 12 }}>
              {pains.map((p) => (
                <li key={p} style={{ display: "flex", gap: 10, fontSize: 14.5, lineHeight: 1.55 }}>
                  <span style={{ color: "#3FAE7A", flexShrink: 0 }}>—</span>
                  <span>{p}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div style={{ maxWidth: 1000, margin: "0 auto", padding: "10px 32px 80px" }}>
          <h2 style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 24, textAlign: "center", marginBottom: 36 }}>
            Що саме допомагає
          </h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 18 }}>
            {features.map((f) => (
              <div
                key={f.n}
                style={{ background: GRAY_100, border: `1px solid ${LINE}`, borderRadius: 16, padding: "22px 24px", boxShadow: CARD_SHADOW }}
              >
                <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 8 }}>{f.n}</div>
                <div style={{ color: MUTED, fontSize: 13.5, lineHeight: 1.6 }}>{f.d}</div>
              </div>
            ))}
          </div>
        </div>

        <div style={{ maxWidth: 700, margin: "0 auto", padding: "0 32px 100px", textAlign: "center" }}>
          <div style={{ background: "linear-gradient(160deg, #0A0A0A 0%, #0F2A1D 60%, #123726 100%)", borderRadius: 24, padding: "44px 36px", color: WHITE }}>
            <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 22, marginBottom: 12 }}>
              Безкоштовно назавжди, і 7 днів повного Pro на старті
            </div>
            <p style={{ color: "#B9BDB8", fontSize: 14, marginBottom: 24, lineHeight: 1.6 }}>
              Пошук, аналітика й калькулятор — безкоштовні завжди. Плюс тиждень необмежених AI-чернеток і AI-чату одразу
              після реєстрації, щоб побачити повну користь, а не лише урізану версію.
            </p>
            <Link
              href="/login?mode=signup&redirect=%2Fdesk"
              className="btn-pop"
              style={{ display: "inline-block", background: GREEN, color: WHITE, textDecoration: "none", padding: "13px 26px", borderRadius: 100, fontWeight: 600, fontSize: 14.5 }}
            >
              {ctaLabel}
            </Link>
          </div>
        </div>
      </div>
    </PublicNav>
  );
}
