/**
 * app/apple-icon.tsx
 *
 * Більша версія тієї самої мітки (180×180) — iOS "Додати на екран Home",
 * закладки тощо. Той самий концепт, що в app/icon.tsx, просто з запасом
 * простору під заокруглення, яке сама iOS накладає поверх.
 *
 * Чорний фон і без роздільної лінії — той самий фікс, що в app/icon.tsx
 * (правка користувача 2026-09-21: лінія рендерилась нечітко).
 */

import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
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
        <div style={{ color: "#F7F6F2", fontSize: 92, fontWeight: 700 }}>TI</div>
      </div>
    ),
    { ...size }
  );
}
