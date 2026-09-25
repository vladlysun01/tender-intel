"use client";

/**
 * app/pricing/PricingNav.tsx
 *
 * /pricing — публічна маркетингова сторінка (SEO, посилання з лендінгу
 * для анонімних відвідувачів), тому не може жити під app/(app)/ (той
 * layout редіректить на /login без сесії). Але вона ж лінкується і
 * ЗСЕРЕДИНИ застосунку — пункт "Тарифи" в AppShell (TOP_UTILITY),
 * кнопки в /account — і для залогіненого користувача це мало виглядати
 * як та сама навігація, що на решті застосунку.
 *
 * Правка 2026-09-25 (знайдено користувачем живим скріншотом): тут і
 * досі рендерився старий Nav.tsx — той самий плаский однорядковий
 * навбар з 13+ пунктів, якого AppShell (2026-09-24) вже давно замінив
 * УСЮДИ в застосунку. Ніхто не оновив цей файл під час того переходу.
 *
 * Тепер обгортає ВЕСЬ вміст сторінки (не просто рядок нагорі): є сесія
 * — той самий AppShell, що на /dashboard і решті застосунку (вкладки
 * Тендери/Продажі, контекстний сайдбар, акаунт); немає (типовий
 * випадок для анонімного трафіку) — публічний SiteNav без сайдбару,
 * як на лендінгу й юридичних сторінках.
 */

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import AppShell from "../AppShell";
import SiteNav from "../SiteNav";

export default function PricingShell({ children }: { children: React.ReactNode }) {
  const [userEmail, setUserEmail] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUserEmail(data.session?.user.email ?? null));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setUserEmail(newSession?.user.email ?? null);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  if (userEmail) return <AppShell userEmail={userEmail}>{children}</AppShell>;
  return (
    <>
      <SiteNav />
      {children}
    </>
  );
}
