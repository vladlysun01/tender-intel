"use client";

/**
 * app/AppShell.tsx
 *
 * Фаза 1 перебудови дашборду (roadmap, 2026-09-24): замість плаского
 * Nav.tsx на 12+ пунктів в один рядок — дві вкладки зверху (Тендери/
 * Продажі, підсвічені кольором за активністю) + контекстна бокова панель
 * зліва, набір інструментів якої змінюється залежно від вкладки. Той
 * самий принцип, що вже існує в структурі роутів (/sales/* дзеркалить
 * /*) — категоризація нижче не вигадана, а зібрана з того, що вже є.
 *
 * Замінює Nav.tsx у app/(app)/layout.tsx — цей компонент сам рендерить
 * і шапку, і сайдбар, і `children` (бере на себе весь shell, не лише
 * навбар, як робив старий Nav).
 */

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import Logo from "./Logo";

const GREEN = "#1F7A4D";
const GREEN_SOFT = "#EAF3EE";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const INK = "#1C1B1A";

type SidebarLink = { href: string; label: string };
type SidebarGroup = { label: string; links: SidebarLink[] };

// Стиль вкладки Тендери/Продажі — винесено, бо тепер рендериться в
// ДВОХ різних місцях рядка (розведені по різні боки, не поруч), а не
// одним .map() по масиву. Активна "пробиває" сіру риску-розділювач
// рядка знизу (alignSelf:"stretch" + marginBottom:-1 + власний білий
// borderBottom, що перекриває свій відрізок сірої лінії).
function tabLinkStyle(active: boolean): React.CSSProperties {
  return {
    fontSize: 14,
    fontWeight: 600,
    textDecoration: "none",
    display: "flex",
    alignItems: "center",
    padding: "8px 16px",
    color: active ? GREEN : MUTED,
    background: active ? "#fff" : "transparent",
    alignSelf: active ? "stretch" : "center",
    marginBottom: active ? -1 : 0,
    border: active ? `1px solid ${LINE}` : "1px solid transparent",
    borderBottom: active ? "1px solid #fff" : "1px solid transparent",
    borderRadius: "10px 10px 0 0",
    position: "relative",
    zIndex: active ? 2 : 1,
    transition: "all .15s",
  };
}

const TENDER_GROUPS: SidebarGroup[] = [
  { label: "Пошук", links: [
    // "Дашборд" → "Список тендерів" (2026-09-25, запит користувача:
    // "дашборд можливо потрібно перейменувати, більше підходить на
    // стрічку тендерів") — узгоджено з тим, як уже названо дзеркальний
    // пункт на боці Продажів ("Список лотів"), а не вигадано наново.
    { href: "/dashboard", label: "Список тендерів" },
  ]},
  { label: "Аналітика", links: [
    { href: "/radar", label: "Радар переторгів" },
    { href: "/trends", label: "Тренди цін" },
    { href: "/plans", label: "Плани закупівель" },
    { href: "/companies", label: "Компанії" },
  ]},
  { label: "Інструменти", links: [
    { href: "/calculator", label: "Калькулятор" },
  ]},
];

const SALES_GROUPS: SidebarGroup[] = [
  { label: "Пошук", links: [
    { href: "/sales", label: "Список лотів" },
    { href: "/sales/map", label: "3D-карта" },
    // "Мій конвеєр" живе на /sales/desk (2026-09-25) — окреме контекстне
    // посилання "Мій деск" у сайдбарі, не тут.
  ]},
  { label: "Аналітика", links: [
    { href: "/sales/radar", label: "Радар переторгів" },
    { href: "/sales/trends", label: "Тренди цін" },
    { href: "/sales/companies", label: "Досьє продавця" },
  ]},
  { label: "Інструменти", links: [
    { href: "/sales/calculator", label: "Калькулятор" },
  ]},
];

// Сторінки поза "Тендери"/"Продажі" — не належать жодній з двох вкладок,
// лишаються в компактному верхньому кластері праворуч, а не плодять
// третю вкладку чи засмічують сайдбар.
const TOP_UTILITY: SidebarLink[] = [
  { href: "/pricing", label: "Тарифи" },
  { href: "/team", label: "Команда" },
];

const ADMIN_EMAILS = (process.env.NEXT_PUBLIC_ADMIN_EMAILS ?? "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

export default function AppShell({ userEmail, children }: { userEmail: string | null; children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);

  const isSales = pathname?.startsWith("/sales") ?? false;
  const groups = isSales ? SALES_GROUPS : TENDER_GROUPS;
  // Деск — робоча зона (конвеєр + інструменти), контекстна за вкладкою.
  // /account — особисте ЛК (профіль/тариф/команда), СПІЛЬНЕ для обох
  // вкладок (2026-09-25: "в тому лк будуть персональні настройки" —
  // одна адреса незалежно від активної вкладки, на відміну від деска).
  const deskHref = isSales ? "/sales/desk" : "/desk";
  const isAdmin = !!userEmail && ADMIN_EMAILS.includes(userEmail.toLowerCase());

  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) setAccountOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  async function handleLogout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  return (
    <div style={{ minHeight: "100vh" }}>
      <style>{`
        .shell-body { display: flex; }
        .shell-sidebar { display: block; }
        .shell-sidebar-toggle { display: none; }
        .shell-tab-label { display: inline; }
        @media (max-width: 860px) {
          .shell-sidebar { display: none; }
          .shell-sidebar.open {
            display: block; position: fixed; top: 60px; left: 0; bottom: 0; z-index: 60;
            background: #fff; overflow-y: auto; box-shadow: 0 12px 32px -8px rgba(28,27,26,0.25);
          }
          .shell-sidebar-toggle { display: flex; }
          .shell-overlay { display: block; }
        }
        @media (min-width: 861px) { .shell-overlay { display: none; } }
      `}</style>

      {/* Топбар — лого + дві вкладки (підсвічені за активністю) + компактний
          кластер праворуч (тарифи/команда/акаунт), а не 12 рівноправних
          пунктів в один рядок, як було раніше (Nav.tsx). */}
      <header
        style={{
          position: "sticky",
          top: 0,
          zIndex: 50,
          background: "rgba(255,255,255,0.94)",
          backdropFilter: "blur(12px)",
          padding: "10px 20px 0",
        }}
      >
        {/* Риска-розділювач тепер на ЦЬОМУ рядку (не на <header>), щоб
            активна вкладка могла "пробити" її й на 1px з'єднатись з
            контентом знизу — border живе тут, а тег вкладки перекриває
            рівно свій відрізок через marginBottom:-1 (запит користувача
            2026-09-25, малюнок: лінія не йде суцільно під активною
            вкладкою, а обходить її). alignItems:"stretch" замість
            "center" — щоб alignSelf:"stretch" на активній вкладці міг
            розтягнути її на всю висоту рядка без магічних пікселів. */}
        {/* БЕЗ maxWidth (2026-09-25, живий скріншот користувача) —
            "Продажі" мав опинятись біля правого краю ЕКРАНА, поруч із
            Тарифи/Команда/аватаром, а централізована колонка 1400px
            лишала порожні поля з обох боків на широких екранах і тягла
            "Продажі" ближче до центру, не до правого краю. */}
        <div style={{ display: "flex", alignItems: "stretch", gap: 20, borderBottom: `1px solid ${LINE}`, paddingBottom: 10 }}>
          <button
            className="shell-sidebar-toggle"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label="Меню інструментів"
            style={{
              alignSelf: "center",
              background: "none", border: `1px solid ${LINE}`, borderRadius: 8,
              width: 36, height: 36, alignItems: "center", justifyContent: "center", cursor: "pointer", fontSize: 16, flexShrink: 0,
            }}
          >
            {sidebarOpen ? "✕" : "☰"}
          </button>

          <a href="/" style={{ alignSelf: "center", display: "flex", alignItems: "center", textDecoration: "none", flexShrink: 0 }}>
            <Logo size="compact" />
          </a>

          {/* Вкладки тепер РОЗНЕСЕНІ по різні боки навбару, не стоять
              поруч (2026-09-25, малюнок користувача — "тендер і продажі
              не стоять рядом а розділені", той самий "розділити
              приблизно пополам", що просив ще раніше): Тендери — одразу
              біля лого зліва, Продажі — біля Тарифів/Команди справа,
              між ними гнучкий проміжок (flex:1 нижче). Ведуть одразу на
              Деск, не на пошуковий список ("коли перемикаєся... шоб
              відкривався деск а не дашборд").
              Риска-розділювач під рядком — суцільна (border на самому
              рядку), АКТИВНА вкладка "пробиває" її: alignSelf:"stretch"
              розтягує саме її на всю висоту рядка, marginBottom:-1 і
              власний білий borderBottom перекривають рівно свій відрізок
              сірої лінії — лінія оминає активну вкладку, не йде під нею
              суцільно, з обох можливих позицій. */}
          <Link href="/desk" style={tabLinkStyle(!isSales)}>
            Тендери
          </Link>

          <div style={{ flex: 1 }} />

          <Link href="/sales/desk" style={tabLinkStyle(isSales)}>
            Продажі
          </Link>

          {/* Компактний кластер: тарифи/команда завжди на видноті, решта —
              за випадним меню акаунту, щоб не плодити знову довгий рядок. */}
          <div style={{ alignSelf: "center", display: "flex", alignItems: "center", gap: 4 }} className="shell-tab-label">
            {TOP_UTILITY.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                style={{ fontSize: 13.5, fontWeight: 500, color: pathname === l.href ? GREEN : MUTED, textDecoration: "none", padding: "8px 12px" }}
              >
                {l.label}
              </Link>
            ))}
          </div>

          {userEmail && (
            <div ref={accountRef} style={{ alignSelf: "center", position: "relative" }}>
              <button
                onClick={() => setAccountOpen((v) => !v)}
                style={{
                  display: "flex", alignItems: "center", gap: 8, background: "none",
                  border: `1px solid ${LINE}`, borderRadius: 100, padding: "6px 12px", cursor: "pointer",
                }}
              >
                <span
                  style={{
                    width: 24, height: 24, borderRadius: "50%", background: GREEN, color: "#fff",
                    display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, flexShrink: 0,
                  }}
                >
                  {userEmail[0]?.toUpperCase()}
                </span>
                <span style={{ fontSize: 13, color: MUTED }}>▾</span>
              </button>

              {accountOpen && (
                <div
                  style={{
                    position: "absolute", right: 0, top: "calc(100% + 8px)", background: "#fff",
                    border: `1px solid ${LINE}`, borderRadius: 10, boxShadow: "0 12px 28px -8px rgba(28,27,26,0.2)",
                    minWidth: 190, overflow: "hidden", zIndex: 70,
                  }}
                >
                  <div style={{ padding: "10px 14px", fontSize: 12.5, color: MUTED, borderBottom: `1px solid ${LINE}` }}>{userEmail}</div>
                  {/* Особисте ЛК — завжди /account незалежно від вкладки
                      (2026-09-25: профіль/тариф/команда спільні, на
                      відміну від контекстного Деска нижче в сайдбарі). */}
                  <Link href="/account" onClick={() => setAccountOpen(false)} style={{ display: "block", padding: "10px 14px", fontSize: 13.5, color: INK, textDecoration: "none" }}>
                    Профіль
                  </Link>
                  {isAdmin && (
                    <Link href="/admin" onClick={() => setAccountOpen(false)} style={{ display: "block", padding: "10px 14px", fontSize: 13.5, color: INK, textDecoration: "none" }}>
                      Адмінка
                    </Link>
                  )}
                  <button
                    onClick={handleLogout}
                    style={{
                      display: "block", width: "100%", textAlign: "left", padding: "10px 14px", fontSize: 13.5,
                      color: MUTED, background: "none", border: "none", borderTop: `1px solid ${LINE}`, cursor: "pointer", fontFamily: "'Inter', sans-serif",
                    }}
                  >
                    Вийти
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {sidebarOpen && <div className="shell-overlay" onClick={() => setSidebarOpen(false)} style={{ position: "fixed", inset: 0, top: 60, background: "rgba(0,0,0,0.3)", zIndex: 55 }} />}

      <div className="shell-body">
        {/* Контекстна бокова панель — набір груп змінюється залежно від
            активної вкладки (isSales), запит користувача 2026-09-24:
            "перехожу на вкладку продажів і в мене змінюються інструменти". */}
        <aside
          className={`shell-sidebar ${sidebarOpen ? "open" : ""}`}
          style={{ width: 220, flexShrink: 0, padding: "24px 14px", borderRight: `1px solid ${LINE}` }}
        >
          {/* Мій деск — контекстний (2026-09-25: "цей лк де конвеєр давай
              переіменуємо в деск, типу робочої зони"). Особисте ЛК
              (профіль/тариф/команда) переїхало на спільний /account,
              доступне через профіль у шапці — тут лишається лише
              контекстна робоча зона. */}
          <div style={{ marginBottom: 22 }}>
            <Link
              href={deskHref}
              style={{
                display: "block",
                fontSize: 13.5,
                fontWeight: pathname === deskHref ? 600 : 500,
                color: pathname === deskHref ? GREEN : INK,
                background: pathname === deskHref ? GREEN_SOFT : "transparent",
                textDecoration: "none",
                padding: "8px 10px",
                borderRadius: 8,
              }}
            >
              🗂️ Мій деск
            </Link>
          </div>

          {/* Заголовки груп (ПОШУК/АНАЛІТИКА/ІНСТРУМЕНТИ) прибрано
              2026-09-25 (запит користувача: "вже не потрібно") — самих
              пунктів у кожній вкладці лишилось мало, категоризація більше
              не несе орієнтаційної користі, лише візуальний шум. Групи як
              структура даних (groups) лишились — відступ між ними й далі
              дає легке угруповання без напису-заголовка. */}
          {groups.map((group, i) => (
            <div key={i} style={{ marginBottom: 22 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                {group.links.map((l) => {
                  const active = pathname === l.href;
                  return (
                    <Link
                      key={l.href}
                      href={l.href}
                      style={{
                        fontSize: 13.5,
                        fontWeight: active ? 600 : 500,
                        color: active ? GREEN : INK,
                        background: active ? GREEN_SOFT : "transparent",
                        textDecoration: "none",
                        padding: "8px 10px",
                        borderRadius: 8,
                      }}
                    >
                      {l.label}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </aside>

        <main style={{ flex: 1, minWidth: 0 }}>{children}</main>
      </div>
    </div>
  );
}
