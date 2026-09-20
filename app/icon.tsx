/**
 * app/icon.tsx
 *
 * Фавікон — раніше не було зовсім, браузер сам малював дефолтну літеру
 * (запит користувача 2026-09-21). Той самий концепт "T | I", що в
 * Logo.tsx (роздільник-лінія між літерами), але жирнішим системним
 * шрифтом замість тонкого Italiana — на 16-32px серифні деталі й тонка
 * лінія логотипу однаково не читались би, тут важливіша впізнаваність
 * у крихітному розмірі, а не пікселева точність до основного лого.
 * Next.js App Router автоматично підхоплює app/icon.tsx як фавікон.
 *
 * Чорний фон (без зеленого) і без роздільної лінії — правка користувача
 * 2026-09-21: тонка лінія-роздільник на 16-32px рендерилась нечітко,
 * "TI" суцільним написом читається краще в такому крихітному розмірі.
 */

import { ImageResponse } from "next/og";

export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          background: "#1C1B1A",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <div style={{ color: "#F7F6F2", fontSize: 18, fontWeight: 700 }}>TI</div>
      </div>
    ),
    { ...size }
  );
}
