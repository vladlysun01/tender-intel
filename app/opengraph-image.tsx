/**
 * app/opengraph-image.tsx
 *
 * SEO-аудит 2026-09-24 ("зверни увагу на сео, для кращого рендеру") —
 * до цього НЕ БУЛО жодного og:image взагалі: посилання на сайт у Slack/
 * Telegram/Twitter рендерились без картки-прев'ю (лише голий текст),
 * бо metadata.openGraph в app/layout.tsx не мав images. Next.js App
 * Router сам підхоплює цей файл як дефолтний og:image для будь-якої
 * сторінки без власного override (напр. /news/[slug] лишає свій опис,
 * але успадковує ЦЮ картинку). Той самий чорний бренд-фон, що й
 * icon.tsx/apple-icon.tsx, тут — з повним написом і слоганом, бо розмір
 * (1200×630) дозволяє текст, а не лише "TI".
 */

import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          background: "#1C1B1A",
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          justifyContent: "center",
          padding: "0 90px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18, marginBottom: 28 }}>
          <div
            style={{
              width: 64,
              height: 64,
              borderRadius: 14,
              background: "#F7F6F2",
              color: "#1C1B1A",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 26,
              fontWeight: 700,
            }}
          >
            TI
          </div>
          <div style={{ color: "#F7F6F2", fontSize: 34, fontWeight: 600, letterSpacing: -0.5 }}>Tender Intel</div>
        </div>
        <div style={{ color: "#F7F6F2", fontSize: 52, fontWeight: 600, lineHeight: 1.15, maxWidth: 920 }}>
          Моніторинг тендерів Prozorro в реальному часі
        </div>
        <div style={{ color: "#9A9A94", fontSize: 26, marginTop: 22, maxWidth: 820 }}>
          Пошук · аналітика замовників · досьє компаній · радар переторгів · AI-чернетка заявки
        </div>
      </div>
    ),
    { ...size }
  );
}
