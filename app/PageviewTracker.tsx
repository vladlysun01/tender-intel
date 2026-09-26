"use client";

/**
 * app/PageviewTracker.tsx
 *
 * ROADMAP-16: базова аналітика трафіку. До цього track()/funnel_events
 * фіксували лише дії ЗАЛОГІНЕНИХ користувачів усередині застосунку — на
 * публічних сторінках (лендінг, /pricing, /news/*) не було НІЧОГО, ні
 * свого трекінгу, ні Google Analytics (перевірено 2026-09-26). Без цього
 * неможливо дізнатись, чи аутріч-листи й SEO-статті взагалі приводять
 * людей на сайт.
 *
 * Не новий сервіс і не Google Analytics (немає бюджету на платні тарифи
 * Plausible/Umami Cloud, а self-host — окрема інфраструктура, якої в
 * проєкті на Vercel+Supabase зараз нема) — розширення вже існуючого
 * first-party обліку (funnel_events, той самий track()), яке й так
 * fire-and-forget і не блокує рендер, без банера згоди (не встановлює
 * жодних cookie, лише сам факт відвідування).
 *
 * UTM-параметри (utm_source/utm_medium/utm_campaign) читаються з URL —
 * посилання в майбутніх аутріч-листах позначатимуться
 * ?utm_source=outreach&utm_campaign=... (lib/utm.ts), щоб бачити саме
 * їхній трафік окремо від органіки/прямих заходів.
 */

import { useEffect } from "react";
import { track } from "@/lib/track";

export default function PageviewTracker() {
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      track("pageview", {
        path: window.location.pathname,
        referrer: document.referrer || null,
        utm_source: params.get("utm_source"),
        utm_medium: params.get("utm_medium"),
        utm_campaign: params.get("utm_campaign"),
      });
    } catch {
      // тихо ігноруємо — аналітика не повинна зламати сторінку
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
