/**
 * app/Logo.tsx
 *
 * "T | I" + підпис "TENDER INTEL" на шрифті Italiana (обрано користувачем
 * 2026-09-19 з-поміж кількох варіантів — витягнутий, тонкий, класичний
 * стиль, найближчий до наданого референсу). Справжній текст, не растрове
 * зображення (public/logo.png був тимчасовим PNG-плейсхолдером) — лишається
 * чітким на будь-якому розмірі й екрані.
 */

const INK = "#1C1B1A";

export default function Logo({ size = "compact" }: { size?: "compact" | "large" }) {
  const markSize = size === "large" ? 44 : 20;
  const dividerHeight = size === "large" ? 34 : 15;
  const gap = size === "large" ? 8 : 4;
  const captionSize = size === "large" ? 11 : 7;
  const captionSpacing = size === "large" ? 4 : 2;

  return (
    <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", lineHeight: 1 }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap, fontFamily: "'Italiana', serif" }}>
        <span style={{ fontSize: markSize, color: INK }}>T</span>
        <span style={{ width: 1, height: dividerHeight, background: INK, display: "inline-block" }} />
        <span style={{ fontSize: markSize, color: INK }}>I</span>
      </span>
      {size === "large" && (
        <span
          style={{
            marginTop: 6,
            fontFamily: "'Italiana', serif",
            fontSize: captionSize,
            letterSpacing: captionSpacing,
            color: INK,
          }}
        >
          TENDER INTEL
        </span>
      )}
    </span>
  );
}
