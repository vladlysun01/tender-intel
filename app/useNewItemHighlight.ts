"use client";

/**
 * app/useNewItemHighlight.ts
 *
 * "Непрочитане" підсвічування нових тендерів/лотів (запит користувача
 * 2026-09-20: "підтянулися нові тендери яких користувач ще не бачив і
 * вони підсвітяться світлозеленим наче не прочитане смс і через
 * декілька секунд стають як звичайні"). Локально в браузері
 * (localStorage) — це суто візуальна "чи заходив я на цю сторінку
 * раніше" позначка для однієї людини на одному пристрої, а не спільний
 * стан команди, тому окрема таблиця в базі була б зайвою.
 *
 * lastSeen фіксується в useState (не useRef) — саме тому підсвітка
 * взагалі спрацьовує: рефи не тригерять перерендер, а значення
 * читається вже ПІД ЧАС першого рендеру списку.
 */

import { useEffect, useState } from "react";

const FADE_DELAY_MS = 4000;

export function useNewItemHighlight(storageKey: string) {
  const [lastSeen, setLastSeen] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [fadeStarted, setFadeStarted] = useState(false);

  useEffect(() => {
    try {
      setLastSeen(localStorage.getItem(storageKey));
    } catch {
      // приватний режим / заблоковане сховище — просто без підсвітки цього разу
    }
    setReady(true);
    // Запис нового "бачив" — лише ПІСЛЯ згасання підсвітки, не одразу:
    // (а) саме так описано в задачі ("через декілька секунд стають...
    // переглянуті"); (б) React StrictMode в dev двічі підряд викликає
    // цей ефект — миттєвий запис на першому виклику стирав би оригінальне
    // значення ще до того, як другий виклик встиг би його прочитати.
    const t = setTimeout(() => {
      setFadeStarted(true);
      try {
        localStorage.setItem(storageKey, new Date().toISOString());
      } catch {}
    }, FADE_DELAY_MS);
    return () => clearTimeout(t);
  }, [storageKey]);

  function isNew(dateStr: string | null | undefined): boolean {
    if (!ready || !lastSeen || !dateStr) return false;
    const d = new Date(dateStr);
    return !Number.isNaN(d.getTime()) && d > new Date(lastSeen);
  }

  return { isNew, fadeStarted };
}
