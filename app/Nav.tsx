"use client";

import { usePathname } from "next/navigation";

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
];

export default function Nav() {
  const pathname = usePathname();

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
      <div style={{ display: "flex", gap: 22, flexWrap: "wrap" }}>
        {LINKS.map((l) => (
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
    </nav>
  );
}
