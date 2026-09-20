/**
 * app/ArticleBody.tsx
 *
 * Мінімальний рендерер легкого markdown для статей (articles.content) —
 * навмисно НЕ dangerouslySetInnerHTML (контент генерує AI з наших же
 * даних, ризик низький, але немає потреби ризикувати заради формату:
 * підтримуємо лише "## " заголовки, "**жирний**", "- " списки, решта —
 * звичайні абзаци). Той самий компонент і для превʼю в /admin/articles,
 * і для публічної сторінки /news/[slug].
 */

import type { ReactNode } from "react";

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((p, i) =>
    p.startsWith("**") && p.endsWith("**") ? <strong key={`${keyPrefix}-${i}`}>{p.slice(2, -2)}</strong> : <span key={`${keyPrefix}-${i}`}>{p}</span>
  );
}

export default function ArticleBody({ content }: { content: string }) {
  const blocks = content.split(/\n\s*\n/); // абзаци — по порожньому рядку
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {blocks.map((block, i) => {
        const trimmed = block.trim();
        if (!trimmed) return null;

        if (trimmed.startsWith("## ")) {
          return (
            <h3 key={i} style={{ fontSize: 18, fontWeight: 600, marginTop: 8 }}>
              {renderInline(trimmed.slice(3), `h${i}`)}
            </h3>
          );
        }

        const lines = trimmed.split("\n").map((l) => l.trim());
        if (lines.every((l) => l.startsWith("- "))) {
          return (
            <ul key={i} style={{ margin: 0, paddingLeft: 22, display: "flex", flexDirection: "column", gap: 6 }}>
              {lines.map((l, j) => (
                <li key={j}>{renderInline(l.slice(2), `li${i}-${j}`)}</li>
              ))}
            </ul>
          );
        }

        return (
          <p key={i} style={{ margin: 0, lineHeight: 1.7 }}>
            {renderInline(trimmed, `p${i}`)}
          </p>
        );
      })}
    </div>
  );
}

// Короткий текстовий preview (для /admin/articles — без розмітки).
export function articlePreviewText(content: string, maxLen = 160): string {
  const plain = content.replace(/^##\s*/gm, "").replace(/\*\*/g, "").replace(/^-\s*/gm, "");
  return plain.length > maxLen ? plain.slice(0, maxLen).trim() + "…" : plain.trim();
}
