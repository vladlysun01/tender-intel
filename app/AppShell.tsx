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

  // Зелена лінія під шапкою, що не доходить до логотипу — той самий
  // прийом, що на лендінгу/SiteNav.tsx (запит користувача, 2026-09-26:
  // "збільши емблему як на лендінгу... і зроби таку штуку як і на
  // лендінгу зелену полоску, щоб вона не доходила саме до логотипу").
  // Вимірюємо правий край логотипу відносно рядка шапки, лінія починається
  // трохи правіше (+22px повітря) і йде до кінця рядка.
  const headerRef = useRef<HTMLDivElement>(null);
  const logoRef = useRef<HTMLAnchorElement>(null);
  const [lineLeft, setLineLeft] = useState(150);
  const [lineIn, setLineIn] = useState(false);

  useEffect(() => {
    function measure() {
      if (headerRef.current && logoRef.current) {
        setLineLeft(logoRef.current.getBoundingClientRect().right - headerRef.current.getBoundingClientRect().left + 22);
      }
    }
    measure();
    window.addEventListener("resize", measure);
    const raf = requestAnimationFrame(() => setLineIn(true));
    return () => {
      window.removeEventListener("resize", measure);
      cancelAnimationFrame(raf);
    };
  }, []);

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

        /* Мобільна шапка (2026-09-26, запит користувача) — на вузькому
           екрані гамбургер + лого + вкладки Тендери/Продажі + Тарифи/Команда +
           аватар в один ряд не влазять. "Тарифи"/"Команда" ховаємо тут (вони
           продубльовані в випадному меню профілю нижче — shell-dropdown-utility),
           решту елементів стискаємо замість переносу рядка. */
        @media (max-width: 640px) {
          .shell-tab-label { display: none !important; }
          .shell-header-row { gap: 10px !important; }
          .shell-tabs { gap: 4px !important; }
          .shell-tabs a { padding: 7px 11px !important; font-size: 13px !important; }
          .shell-header { padding: 10px 12px !important; }
          /* Лого тепер position:absolute (top:20/left:32 — десктопні
             значення) — на мобільному вужчий padding (10/12) і видимий
             гамбургер (36px) перед лого, тож і top, і left треба зменшити,
             інакше лого виштовхне за межі коротшої шапки або накладеться
             на гамбургер. */
          .shell-logo-anchor { top: 8px !important; left: 58px !important; }
          /* shell-logo-placeholder (розпірка на місці лого в рядку) —
             фіксовані 100px каліброваны під десктопний logo+left:32, де
             вона йде ПЕРШИМ елементом рядка. На мобільному гамбургер
             (36px) уже є окремим елементом ПЕРЕД цією розпіркою, і сам
             логотип зсунутий лише на left:58 (не 32+100) — тому 100px тут
             зайві й виштовхували кнопку акаунту на 23px за межі екрана
             (знайдено живим виміром після фіксу /checkout, той самий
             рядок на кожній сторінці застосунку). */
          .shell-logo-placeholder { width: 70px !important; }
          /* minHeight:84 на .shell-header (inline, нижче) калібрований під
             ДЕСКТОПНИЙ відступ лого (top:20) — на мобільному лого й так
             підняте вище (top:8 вище), тож 84px стає зайвим порожнім
             простором (запит користувача, 2026-10-01: "навбар став дуже
             високим"). 76px — виміряно живим Playwright-тестом: якраз
             вистачає під logoBottom ~70px на 390px-вʼюпорті, без зайвого
             повітря. Зелену лінію на мобільному просто прибираємо (той
             самий запит) — вона оформлена під ширший рядок вкладок/лого,
             на вузькому екрані лише займає місце. */
          /* box-sizing:border-box тут обовʼязковий — без нього min-height
             рахується лише для content-box, і padding (10+10) додається
             ПОВЕРХ, даючи 96px замість задуманих ~74 (знайдено живим
             виміром: computedMinHeight справді був 76px, але реальна
             висота рамки — 96px). */
          .shell-header { min-height: 74px !important; box-sizing: border-box !important; }
          .site-nav-line { display: none !important; }
        }
        @media (min-width: 641px) { .shell-dropdown-utility { display: none !important; } }
      `}</style>

      {/* Топбар — лого + дві вкладки (підсвічені за активністю) + компактний
          кластер праворуч (тарифи/команда/акаунт), а не 12 рівноправних
          пунктів в один рядок, як було раніше (Nav.tsx). */}
      <header
        ref={headerRef}
        className="shell-header"
        style={{
          position: "sticky",
          top: 0,
          zIndex: 50,
          background: "rgba(255,255,255,0.94)",
          backdropFilter: "blur(12px)",
          // Виміряно напряму на живому лендінгу (Playwright, 2026-09-26):
          // padding "20px 32px" — вертикаль 20 (разом із marginBottom:-19
          // на лого нижче дає низ мітки ~1px від межі шапки), горизонталь
          // 32 (було 20 — це і лишалось розбіжністю після попереднього
          // фіксу, знайдено повторним виміром і порівнянням репродукції
          // з живим лендінгом пліч-о-пліч, а не здогадкою вчетверте).
          padding: "20px 32px",
          // minHeight (2026-10-01, знайдено користувачем скріншотом з
          // мобільного — підпис "TENDER INTEL" накладався на текст сторінки
          // під час скролу): лого стоїть position:absolute, top:20, і саме
          // через це НЕ впливає на природну висоту шапки — на мобільному
          // .shell-header-row (вкладки/аватар) сам потребує менше місця, ніж
          // top:20 + висота лого (~62px), тому шапка стискалась до ~63px,
          // а підпис лого (низ, ~70px) фізично випадав за межі її
          // непрозорого/розмитого фону. Проблема була не в прозорості
          // шапки (як здавалось зі скріна), а саме в недостатній висоті —
          // виміряно живим Playwright-тестом на /sales/trends, 390px.
          //
          // 2026-10-02 (регресія, знайдена користувачем: "навбар сильно
          // високий сам в мойом дескі") — БЕЗ boxSizing:"border-box" це
          // minHeight рахувався лише для content-box, і padding (20+20)
          // додавався ПОВЕРХ, давши 124px на десктопі замість задуманих
          // 84 (та сама помилка, що вже була й виправлена лише для
          // мобільного медіа-запиту нижче, але не для цього базового
          // значення). Виміряно живим Playwright-тестом на /desk, 1440px.
          minHeight: 84,
          boxSizing: "border-box",
        }}
      >
        {/* Лінія — дочірній елемент самої <header>, не центрованого рядка з
            maxWidth:1400 — інакше на широких екранах вона зупинялась на межі
            1400px замість справжнього правого краю сторінки (запит
            користувача, 2026-09-26: "лінія закінчується, зроби щоб не
            закінчувалась"). right:0 тут — справжній край шапки. */}
        <div
          aria-hidden
          className="site-nav-line"
          style={{
            position: "absolute",
            left: lineLeft,
            right: 0,
            bottom: 0,
            height: 2,
            background: GREEN,
            transformOrigin: "right center",
            transform: lineIn ? "scaleX(1)" : "scaleX(0)",
          }}
        />
        {/* Лого — ПОЗА центрованим рядком (position:absolute напряму на
            <header>), інакше на моніторах ширших за 1400+px рядок
            (maxWidth:1400, margin:auto) центрується й зсуває лого до
            середини екрана — на лендінгу (без maxWidth на самому nav) лого
            завжди рівно 32px від СПРАВЖНЬОГО краю. Саме тому попередній
            фікс "збігався" лише на тестовому вʼюпорті 1400px і розходився
            на реальних ширших моніторах (знайдено користувачем, 2026-09-26:
            "горизонтальна позиція"). top/left — ті самі виміряні значення,
            що на лендінгу (20/32), без потреби в marginBottom-хаку, бо
            елемент повністю поза потоком.
            shell-logo-placeholder нижче в рядку — невидимий "розпірка" того
            самого розміру, щоб інший вміст рядка (вкладки/аватар) не
            з'їжджав туди, де візуально стоїть лого. */}
        <a
          ref={logoRef}
          href="/"
          className="shell-logo-anchor"
          style={{ position: "absolute", top: 20, left: 32, display: "flex", textDecoration: "none", zIndex: 1 }}
        >
          <Logo size="nav" />
        </a>

        <div
          className="shell-header-row"
          style={{ display: "flex", alignItems: "center", gap: 20, minHeight: 42.5, maxWidth: 1400, margin: "0 auto" }}
        >
          <button
            className="shell-sidebar-toggle"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label="Меню інструментів"
            style={{
              background: "none", border: `1px solid ${LINE}`, borderRadius: 8,
              width: 36, height: 36, alignItems: "center", justifyContent: "center", cursor: "pointer", fontSize: 16, flexShrink: 0,
            }}
          >
            {sidebarOpen ? "✕" : "☰"}
          </button>

          {/* Розпірка на місці лого — та сама ширина, що логотип "nav"
              (виміряно: ~100px), щоб вкладки/аватар не з'їжджали в те
              місце, де лого стоїть абсолютно поверх. */}
          <div className="shell-logo-placeholder" style={{ width: 100, flexShrink: 0 }} aria-hidden />

          <nav className="shell-tabs" style={{ display: "flex", gap: 6 }}>
            {[{ href: "/desk", label: "Тендери", active: !isSales }, { href: "/sales/desk", label: "Продажі", active: isSales }].map((t) => (
              <Link
                key={t.href}
                href={t.href}
                style={{
                  fontSize: 14,
                  fontWeight: 600,
                  textDecoration: "none",
                  padding: "8px 16px",
                  borderRadius: 100,
                  color: t.active ? GREEN : MUTED,
                  background: t.active ? GREEN_SOFT : "transparent",
                  transition: "all .15s",
                }}
              >
                {t.label}
              </Link>
            ))}
          </nav>

          <div style={{ flex: 1 }} />

          {/* Компактний кластер: тарифи/команда завжди на видноті, решта —
              за випадним меню акаунту, щоб не плодити знову довгий рядок. */}
          <div style={{ display: "flex", alignItems: "center", gap: 4 }} className="shell-tab-label">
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
            <div ref={accountRef} style={{ position: "relative" }}>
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
                  {/* Дублікат Тарифи/Команда — видно лише на вузькому екрані
                      (shell-dropdown-utility, ховається на десктопі медіа-
                      запитом вище), бо там inline-кластер у шапці ховається. */}
                  <div className="shell-dropdown-utility">
                    {TOP_UTILITY.map((l) => (
                      <Link key={l.href} href={l.href} onClick={() => setAccountOpen(false)} style={{ display: "block", padding: "10px 14px", fontSize: 13.5, color: INK, textDecoration: "none" }}>
                        {l.label}
                      </Link>
                    ))}
                  </div>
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

      {sidebarOpen && (
        <div
          className="shell-overlay"
          onClick={() => setSidebarOpen(false)}
          style={{ position: "fixed", inset: 0, top: 60, background: "rgba(0,0,0,0.2)", backdropFilter: "blur(4px)", WebkitBackdropFilter: "blur(4px)", zIndex: 55 }}
        />
      )}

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
