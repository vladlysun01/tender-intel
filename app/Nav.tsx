"use client";

import { usePathname, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";

const LINKS = [
  { href: "/dashboard", label: "Тендери" },
  { href: "/plans", label: "Плани" },
  { href: "/companies", label: "Компанії" },
  { href: "/radar", label: "Радар" },
  { href: "/trends", label: "Тренди" },
  { href: "/calculator", label: "Калькулятор" },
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
        background: "rgba(255,255,255,0.85)",
        backdropFilter: "blur(12px)",
        borderBottom: `1px solid ${LINE}`,
        padding: "16px 32px",
        display: "flex",
        alignItems: "center",
        gap: 32,
        flexWrap: "wrap",
      }}
    >
      <a
        href="/"
        style={{
          fontFamily: "'Fraunces', serif",
          fontWeight: 500,
          fontSize: 18,
          color: "#1C1B1A",
          textDecoration: "none",
        }}
      >
        TenderIntel
      </a>
      <div style={{ display: "flex", gap: 22, flexWrap: "wrap", flex: 1 }}>
        {links.map((l) => (
          <a
            key={l.href}
            href={l.href}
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
      </div>
      {userEmail && (
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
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
            }}
          >
            Вийти
          </button>
        </div>
      )}
    </nav>
  );
}
