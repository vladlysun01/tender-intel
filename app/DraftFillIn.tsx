"use client";

/**
 * app/DraftFillIn.tsx
 *
 * Інтерактивне заповнення AI-чернетки заявки (generate-draft/route.ts) —
 * запит користувача 2026-09-20: AI лишає в тексті плейсхолдери на кшталт
 * "[ВСТАВИТИ СУМУ]" (сам формат — з промпту в тому роуті), і людина мала
 * вручну шукати очима, де саме клікнути, щоб вписати свої дані. Тепер
 * кожен такий плейсхолдер — окреме поле вводу "в очікуванні тексту":
 * перше плейсхолдер-поле фокусується автоматично при відкритті чернетки,
 * Enter/стрілка вниз перекидає на наступне поле (з виділенням його
 * вмісту — можна відразу друкувати), стрілка вгору — на попереднє,
 * клік мишкою — звичайний фокус у потрібне місце курсора. Статичний
 * текст навколо — нередагований, просто текст.
 *
 * onChange віддає батьківському компоненту вже ЗІБРАНИЙ фінальний текст
 * (з підставленими значеннями замість [...] там, де людина щось ввела) —
 * саме його треба копіювати кнопкою "Скопіювати", а не сирий шаблон.
 */

import { useEffect, useMemo, useRef, useState } from "react";

const FIELD_EMPTY_BORDER = "#C9853D";
const FIELD_EMPTY_BG = "#FDF3E7";
const FIELD_FILLED_BORDER = "#1F7A4D";

type Segment = string | { placeholder: string };

// AI ставить плейсхолдери у квадратних дужках, одним рядком (формат —
// з промпту generate-draft/route.ts: "[ВСТАВИТИ СУМУ]" тощо).
function splitIntoSegments(text: string): Segment[] {
  const parts = text.split(/(\[[^\]\n]{1,160}\])/g).filter((p) => p !== "");
  return parts.map((p) => (/^\[[^\]]+\]$/.test(p) ? { placeholder: p.slice(1, -1) } : p));
}

export default function DraftFillIn({ text, onChange }: { text: string; onChange?: (finalText: string) => void }) {
  const segments = useMemo(() => splitIntoSegments(text), [text]);
  const placeholderIndexes = useMemo(
    () => segments.map((s, i) => (typeof s === "object" ? i : null)).filter((i): i is number => i !== null),
    [segments]
  );
  const [values, setValues] = useState<Record<number, string>>({});
  const inputRefs = useRef<Record<number, HTMLInputElement | null>>({});

  // Автофокус першого поля при відкритті/зміні чернетки — людина може
  // одразу друкувати, не клікаючи нікуди.
  useEffect(() => {
    setValues({});
    const first = placeholderIndexes[0];
    if (first === undefined) return;
    const id = requestAnimationFrame(() => {
      const el = inputRefs.current[first];
      el?.focus();
      el?.select();
    });
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  function buildFinalText(vals: Record<number, string>): string {
    return segments.map((s, i) => (typeof s === "string" ? s : vals[i]?.trim() ? vals[i] : `[${s.placeholder}]`)).join("");
  }

  function jumpTo(currentIndex: number, direction: 1 | -1) {
    const pos = placeholderIndexes.indexOf(currentIndex);
    const nextPos = pos + direction;
    if (nextPos < 0 || nextPos >= placeholderIndexes.length) {
      inputRefs.current[currentIndex]?.blur(); // останнє/перше поле — просто знімаємо фокус
      return;
    }
    const el = inputRefs.current[placeholderIndexes[nextPos]];
    el?.focus();
    el?.select(); // виділяємо вміст — щоб одразу друкувати поверх, навіть якщо поле вже було заповнене
  }

  function handleChange(index: number, value: string) {
    setValues((prev) => {
      const next = { ...prev, [index]: value };
      onChange?.(buildFinalText(next));
      return next;
    });
  }

  return (
    <div style={{ whiteSpace: "pre-wrap" }}>
      {segments.map((s, i) => {
        if (typeof s === "string") return <span key={i}>{s}</span>;
        const value = values[i] ?? "";
        const filled = value.trim().length > 0;
        return (
          <input
            key={i}
            ref={(el) => {
              inputRefs.current[i] = el;
            }}
            value={value}
            placeholder={s.placeholder}
            onChange={(e) => handleChange(i, e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === "ArrowDown") {
                e.preventDefault();
                jumpTo(i, 1);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                jumpTo(i, -1);
              }
            }}
            style={{
              display: "inline-block",
              width: `${Math.max((value || s.placeholder).length + 1, 4)}ch`,
              maxWidth: "100%",
              border: "none",
              borderBottom: `1.5px dashed ${filled ? FIELD_FILLED_BORDER : FIELD_EMPTY_BORDER}`,
              background: filled ? "transparent" : FIELD_EMPTY_BG,
              borderRadius: 3,
              padding: "0 3px",
              margin: "0 1px",
              font: "inherit",
              color: "inherit",
              outline: "none",
            }}
          />
        );
      })}
    </div>
  );
}
