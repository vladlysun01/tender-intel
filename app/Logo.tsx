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

// "nav" — трохи більший за compact, з помітнішим підписом: для шапки
// авторизованого додатку (Nav.tsx), де логотип стоїть сам і має бути
// впізнаваним поруч із пунктами меню, а не губитись дрібним текстом.
const SIZES = {
  compact: { markSize: 22, dividerHeight: 29, dividerWidth: 1.5, gap: 5, captionSize: 7.5, captionSpacing: 2.5, captionMarginTop: 4 },
  nav: { markSize: 34, dividerHeight: 46, dividerWidth: 1.75, gap: 7, captionSize: 10.5, captionSpacing: 3, captionMarginTop: 5 },
  large: { markSize: 44, dividerHeight: 58, dividerWidth: 2, gap: 10, captionSize: 12, captionSpacing: 4.5, captionMarginTop: 8 },
} as const;

export default function Logo({ size = "compact" }: { size?: keyof typeof SIZES }) {
  const { markSize, dividerHeight, dividerWidth, gap, captionSize, captionSpacing, captionMarginTop } = SIZES[size];

  return (
    <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", lineHeight: 1 }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap, fontFamily: "'Italiana', serif", textTransform: "uppercase" }}>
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
          textTransform: "uppercase",
        }}
      >
        TENDER INTEL
      </span>
    </span>
  );
}
