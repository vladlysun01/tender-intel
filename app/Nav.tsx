"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";

const LINKS = [
  { href: "/dashboard", label: "Тендери" },
  { href: "/sales", label: "Продажі" },
  { href: "/sales/map", label: "Карта" },
  { href: "/pipeline", label: "Мій конвеєр" },
  { href: "/team", label: "Команда" },
  { href: "/plans", label: "Плани" },
  { href: "/companies", label: "Компанії" },
  { href: "/radar", label: "Радар" },
  { href: "/trends", label: "Тренди" },
  { href: "/calculator", label: "Калькулятор" },
  { href: "/pricing", label: "Тарифи" },
  { href: "/account", label: "Кабінет" },
];

// Лише для UI (показати/сховати пункт меню) — реальний захист сторінки й
// даних робить /api/admin/stats на сервері через ADMIN_EMAILS (без NEXT_PUBLIC_).
const ADMIN_EMAILS = (process.env.NEXT_PUBLIC_ADMIN_EMAILS ?? "")
  .split(",")
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

export default function Nav({ userEmail }: { userEmail?: string | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const isAdmin = !!userEmail && ADMIN_EMAILS.includes(userEmail.toLowerCase());
  const links = isAdmin ? [...LINKS, { href: "/admin", label: "Адмінка" }] : LINKS;

  async function handleLogout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  return (
    <nav
      style={{
        position: "sticky",
        top: 0,
        zIndex: 50,
        background: "rgba(255,255,255,0.92)",
        backdropFilter: "blur(12px)",
        borderBottom: `1px solid ${LINE}`,
        padding: "16px 32px",
      }}
    >
      {/* 8 пунктів меню + email + вихід не влазять на телефон — на вузьких
          екранах ховаємо посилання й email/"Вийти" за гамбургером у правому
          верхньому кутку, а не даємо їм маячіти зверху поруч з логотипом. */}
      <style>{`
        .nav-row { display: flex; align-items: center; gap: 32px; }
        .nav-links { display: flex; gap: 22px; flex-wrap: wrap; flex: 1; }
        .nav-toggle { display: none; }
        .nav-user { display: flex; align-items: center; gap: 14px; }
        .nav-logout-mobile { display: none; }
        @media (max-width: 720px) {
          .nav-row { gap: 12px; }
          .nav-links { display: none; }
          .nav-toggle { display: flex; margin-left: auto; }
          .nav-user { display: none; }
          .nav-links.open {
            display: flex; flex-direction: column; gap: 4px;
            position: absolute; left: 0; right: 0; top: 100%;
            background: #FFFFFF; border-bottom: 1px solid ${LINE};
            padding: 12px 32px 20px;
          }
          .nav-links.open a, .nav-links.open .nav-logout-mobile { padding: 8px 0; }
          .nav-links.open .nav-logout-mobile {
            display: block;
            border-top: 1px solid ${LINE};
            margin-top: 8px;
            padding-top: 14px;
          }
        }
      `}</style>
      <div className="nav-row">
        <a
          href="/"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            fontFamily: "'Fraunces', serif",
            fontWeight: 500,
            fontSize: 18,
            color: "#1C1B1A",
            textDecoration: "none",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" style={{ width: 32, height: 32, borderRadius: 7, objectFit: "cover", flexShrink: 0 }} />
          TenderIntel
        </a>

        <div className={`nav-links ${mobileOpen ? "open" : ""}`}>
          {links.map((l) => (
            <a
              key={l.href}
              href={l.href}
              onClick={() => setMobileOpen(false)}
              style={{
                fontSize: 14,
                fontWeight: 500,
                textDecoration: "none",
                color: pathname === l.href ? GREEN : MUTED,
              }}
            >
              {l.label}
            </a>
          ))}

          {/* Тільки в мобільному випадному меню — на десктопі email+вихід
              уже показані праворуч у .nav-user, дублювати не треба. */}
          {userEmail && (
            <button
              className="nav-logout-mobile"
              onClick={() => {
                setMobileOpen(false);
                handleLogout();
              }}
              style={{
                background: "none",
                border: "none",
                textAlign: "left",
                color: MUTED,
                fontSize: 14,
                fontFamily: "'Inter', sans-serif",
                cursor: "pointer",
              }}
            >
              {userEmail} · Вийти
            </button>
          )}
        </div>

        <button
          className="nav-toggle"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label="Меню"
          style={{
            background: "none",
            border: `1px solid ${LINE}`,
            borderRadius: 8,
            width: 36,
            height: 36,
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            fontSize: 16,
          }}
        >
          {mobileOpen ? "✕" : "☰"}
        </button>

        {userEmail && (
          <div className="nav-user">
            <span style={{ fontSize: 13, color: MUTED }}>{userEmail}</span>
            <button
              onClick={handleLogout}
              style={{
                fontSize: 13,
                fontWeight: 500,
                color: MUTED,
                background: "none",
                border: `1px solid ${LINE}`,
                borderRadius: 100,
                padding: "6px 14px",
                cursor: "pointer",
                fontFamily: "'Inter', sans-serif",
                whiteSpace: "nowrap",
              }}
            >
              Вийти
            </button>
          </div>
        )}
      </div>
    </nav>
  );
}
