/**
 * lib/track.ts
 *
 * Fire-and-forget облік лійки — ніколи не чекаємо відповідь, ніколи не
 * кидаємо помилку в код, що викликав.
 */
import { supabase } from "@/lib/supabaseClient";

// Фаза 4 дашборду 2.0 (roadmap, 2026-09-24): "трекінг з якої версії
// заходили компанії — моб. чи десктоп" — замість вимагати від кожного
// виклику track() окремо передавати device, підмішуємо його сюди раз,
// в один рядок для ВСІХ подій одразу (включно з майбутнім "login_success").
// Ширина вікна, а не User-Agent sniffing — той самий поріг (860px), що й
// AppShell.tsx уже використовує для мобільного сайдбару.
function deviceType(): "mobile" | "desktop" | "unknown" {
  if (typeof window === "undefined") return "unknown";
  return window.innerWidth <= 860 ? "mobile" : "desktop";
}

export async function track(event: string, meta?: Record<string, unknown>) {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    fetch("/api/track", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}),
      },
      body: JSON.stringify({ event, meta: { ...meta, device: deviceType() } }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // тихо ігноруємо
  }
}
