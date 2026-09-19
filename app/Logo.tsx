/**
 * app/Logo.tsx
 *
 * "T | I" + підпис "TENDER INTEL" на шрифті Italiana (обрано користувачем
 * 2026-09-19 з-поміж кількох варіантів — витягнутий, тонкий, класичний
 * стиль, найближчий до наданого референсу). Справжній текст, не растрове
 * зображення (public/logo.png був тимчасовим PNG-плейсхолдером) — лишається
 * чітким на будь-якому розмірі й екрані.
 *
 * Компонент самодостатній: розділювач — лінія, що виступає над і під
 * літерами (як на референсі), підпис TENDER INTEL завжди знизу мітки,
 * в жодному розмірі — не поруч. Тому в місцях використання логотип
 * стоїть сам, без сусіднього тексту "TenderIntel".
 */

const INK = "#1C1B1A";

export default function Logo({ size = "compact" }: { size?: "compact" | "large" }) {
  const markSize = size === "large" ? 44 : 22;
  const dividerHeight = size === "large" ? 58 : 29;
  const dividerWidth = size === "large" ? 2 : 1.5;
  const gap = size === "large" ? 10 : 5;
  const captionSize = size === "large" ? 12 : 7.5;
  const captionSpacing = size === "large" ? 4.5 : 2.5;
  const captionMarginTop = size === "large" ? 8 : 4;

  return (
    <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", lineHeight: 1 }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap, fontFamily: "'Italiana', serif" }}>
        <span style={{ fontSize: markSize, color: INK }}>T</span>
        <span style={{ width: dividerWidth, height: dividerHeight, background: INK, display: "inline-block" }} />
        <span style={{ fontSize: markSize, color: INK }}>I</span>
      </span>
      <span
        style={{
          marginTop: captionMarginTop,
          fontFamily: "'Italiana', serif",
          fontSize: captionSize,
          letterSpacing: captionSpacing,
          color: INK,
          whiteSpace: "nowrap",
        }}
      >
        TENDER INTEL
      </span>
    </span>
  );
}
