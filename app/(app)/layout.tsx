"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabaseClient";
import AppShell from "../AppShell";

const MUTED = "#87877F";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    // Реальний баг, знайдений користувачем 2026-09-25: після входу через
    // Google людина інколи потрапляла назад на /login, хоча сесія
    // технічно з'явилась за мить по тому. Причина — race condition:
    // supabase-js обробляє OAuth-токен з URL (#access_token=... чи
    // ?code=...) АСИНХРОННО після монтування; якщо getSession() нижче
    // встигає резолвитись РАНІШЕ, ніж ця обробка завершиться, він бачить
    // "сесії ще нема" і одразу редіректить на /login — а сесія, що
    // з'явилась би за мілісекунди по тому через onAuthStateChange, уже
    // не встигає, бо router.replace() почав переносити на інший маршрут.
    // Якщо в URL є ознаки OAuth-редіректу в процесі — не редіректимо на
    // першому "порожньому" getSession(), чекаємо onAuthStateChange (він
    // гарантовано спрацює, щойно supabase-js розбере токен), з
    // запасним таймаутом на випадок, якщо токен виявився невалідним і
    // жодної події так і не прийде.
    const hasPendingOAuthCallback =
      typeof window !== "undefined" &&
      (window.location.hash.includes("access_token") || window.location.search.includes("code="));

    supabase.auth.getSession().then(({ data }) => {
      if (data.session) {
        setSession(data.session);
        setChecked(true);
      } else if (!hasPendingOAuthCallback) {
        setChecked(true);
        router.replace("/login");
      }
      // інакше — чекаємо на onAuthStateChange нижче, не редіректимо передчасно.
    });

    // Ловить і вхід через Google (редірект назад із токеном в URL), і вихід
    const { data: listener } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
      setChecked(true);
      if (!newSession) router.replace("/login");
    });

    // Запасний таймаут — якщо OAuth-токен у URL виявився невалідним чи
    // протермінованим, жодна подія так і не прийде, і сторінка лишилась
    // би на "Завантаження..." назавжди.
    const fallback = hasPendingOAuthCallback
      ? setTimeout(() => {
          setChecked((prev) => {
            if (!prev) router.replace("/login");
            return true;
          });
        }, 5000)
      : undefined;

    return () => {
      listener.subscription.unsubscribe();
      if (fallback) clearTimeout(fallback);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!checked) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: MUTED }}>
        Завантаження...
      </div>
    );
  }

  if (!session) return null; // редірект на /login уже в дорозі

  return <AppShell userEmail={session.user.email ?? null}>{children}</AppShell>;
}
