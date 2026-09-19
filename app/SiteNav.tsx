"use client";

/**
 * app/SiteNav.tsx
 *
 * Спільна легка шапка для сторінок без повного меню застосунку (тарифи,
 * юридичні сторінки) — раніше кожна така сторінка мала свій окремий
 * застарілий <header>/<nav> зі старим маленьким лого й суцільним сірим
 * бордером (знайдено 2026-09-19 на /pricing і в LegalPage.tsx, тоді як
 * Nav.tsx і лендінг уже отримали новий вигляд — звідси й розʼїзд).
 *
 * Той самий прийом, що в Nav.tsx (авторизований застосунок) і на лендінгу
 * (app/page.tsx): збільшене лого, яке трохи заходить на анімовану
 * темно-зелену лінію замість статичного бордера. Тут немає сусіднього
 * списку посилань, тому лінія орієнтується на сам логотип (як на
 * лендінгу), а не на перший пункт меню (як у Nav.tsx).
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Logo from "./Logo";

const GREEN = "#1F7A4D";

export default function SiteNav({ right }: { right?: React.ReactNode }) {
  const navRef = useRef<HTMLElement>(null);
  const logoRef = useRef<HTMLAnchorElement>(null);
  const [lineLeft, setLineLeft] = useState(150);
  const [lineIn, setLineIn] = useState(false);

  useEffect(() => {
    function measure() {
      if (navRef.current && logoRef.current) {
        // +22px — трохи повітря між лого й лінією (впритул виглядало задушено)
        setLineLeft(logoRef.current.getBoundingClientRect().right - navRef.current.getBoundingClientRect().left + 22);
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

  return (
    <nav
      ref={navRef}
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
      <Link
        href="/"
        ref={logoRef}
        style={{ display: "flex", alignItems: "flex-end", marginBottom: -19, position: "relative", zIndex: 1, textDecoration: "none" }}
      >
        <Logo size="nav" />
      </Link>
      {right}
    </nav>
  );
}
