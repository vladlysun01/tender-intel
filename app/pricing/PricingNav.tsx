"use client";

/**
 * app/pricing/PricingNav.tsx
 *
 * /pricing — публічна маркетингова сторінка (SEO, посилання з лендінгу
 * для анонімних відвідувачів), тому не може жити під app/(app)/ (той
 * layout редіректить на /login без сесії). Але вона ж лінкується і
 * ЗСЕРЕДИНИ застосунку — пункт "Тарифи" в Nav.tsx, кнопки в /account —
 * і для залогіненого користувача це виглядало так, ніби він потрапив
 * на інший сайт: замість звичного меню (Тендери/Продажі/.../Кабінет)
 * раптом простий SiteNav з одним лого (знайдено користувачем
 * 2026-09-19, "не знаю навіщо він там інший").
 *
 * Тому перевіряємо сесію тут і показуємо: є сесія — той самий Nav, що
 * на /dashboard і решті застосунку; немає (і поки перевірка не
 * завершилась — типовий випадок для анонімного трафіку) — публічний
 * SiteNav, як на лендінгу й юридичних сторінках.
 */

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import Nav from "../Nav";
import SiteNav from "../SiteNav";

export default function PricingNav() {
  const [userEmail, setUserEmail] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setUserEmail(data.session?.user.email ?? null));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setUserEmail(newSession?.user.email ?? null);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  return userEmail ? <Nav userEmail={userEmail} /> : <SiteNav />;
}
