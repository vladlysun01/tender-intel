/**
 * app/apple-icon.tsx
 *
 * Більша версія тієї самої мітки (180×180) — iOS "Додати на екран Home",
 * закладки тощо. Той самий концепт, що в app/icon.tsx, просто з запасом
 * простору під заокруглення, яке сама iOS накладає поверх.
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
          background: "#1F7A4D",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", color: "#F7F6F2", fontSize: 92, fontWeight: 700 }}>
          <span>T</span>
          <span style={{ width: 6, height: 68, background: "#F7F6F2", margin: "0 14px" }} />
          <span>I</span>
        </div>
      </div>
    ),
    { ...size }
  );
}
