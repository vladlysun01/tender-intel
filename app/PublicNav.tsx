"use client";

/**
 * app/PublicNav.tsx
 *
 * Спільна обгортка для публічних сторінок, які лишаються серверними
 * компонентами (ISR/SEO, export const metadata — client-компонент так
 * не може): /news, /news/[slug] (через LegalPage.tsx), /privacy, /terms,
 * /refund, /contacts. Той самий розʼїзд, що знайшли на /pricing
 * (2026-09-25, PricingNav.tsx): усі ці сторінки рендерили голий SiteNav
 * (лише лого, без жодного шляху назад) — і залогінений користувач, і
 * анонімний відвідувач "застрягали" тут (2026-09-26, знайдено
 * скріншотом /news: "тут навбар добав або якісь кнопки бо є тільки на
 * лендінг").
 *
 * Є сесія — повний AppShell (як на /dashboard, решті застосунку); немає
 * — SiteNav з CTA для анонімного відвідувача (Тарифи + Спробувати).
 * Сторінка-власник лишається async server component і фетчить дані як
 * завжди — просто передає готовий JSX сюди як children (RSC дозволяє
 * серверний контент як children клієнтського компонента).
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import AppShell from "./AppShell";
import SiteNav from "./SiteNav";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";

export default function PublicNav({ children }: { children: React.ReactNode }) {
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUserEmail(data.session?.user.email ?? null);
      setChecked(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setUserEmail(newSession?.user.email ?? null);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  if (userEmail) return <AppShell userEmail={userEmail}>{children}</AppShell>;

  // Поки триває перша перевірка сесії — не блимаємо анонімним CTA на
  // залогіненому екрані на мить (той самий "флеш неправильної шапки", що
  // вже фіксили на /pricing), просто без CTA-кнопок, лого й далі клікабельне.
  return (
    <>
      <SiteNav
        right={
          checked ? (
            <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
              <Link href="/pricing" style={{ fontSize: 14, fontWeight: 500, color: MUTED, textDecoration: "none" }}>
                Тарифи
              </Link>
              <Link
                href="/desk"
                className="btn-pop"
                style={{
                  fontSize: 14,
                  fontWeight: 600,
                  color: "#fff",
                  background: GREEN,
                  textDecoration: "none",
                  padding: "9px 18px",
                  borderRadius: 100,
                }}
              >
                Спробувати безкоштовно →
              </Link>
            </div>
          ) : undefined
        }
      />
      {children}
    </>
  );
}
