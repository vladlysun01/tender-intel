/**
 * lib/anthropic.ts
 *
 * Спільний клієнт для Claude (Anthropic Messages API) — усі 5 AI-фіч
 * перемкнено сюди з Gemini 2026-09-19 (за проханням користувача, щоб
 * реально протестувати AI-функціонал, який досі ніхто наскрізно не
 * перевіряв, після поповнення балансу на Anthropic).
 *
 * Модель — claude-haiku-4-5-20251001, найшвидша й найдешевша з родини
 * Claude 5, доречна саме для цих коротких структурованих задач (чат по
 * тендеру/лоту, структурований аналіз документів у JSON) — не потребує
 * глибокого reasoning топової моделі.
 *
 * ⚠️ Ціна ПОМІТНО вища за Gemini Flash, яку заміняє: $1/$5 за 1М вх./вих.
 * токенів проти $0.30/$2.50 (Haiku 4.5 у ~2.5-3× дорожчий за дію) — це
 * прямо впливає на економіку з lib/ai-economics.md, документ оновлено
 * відповідно. Якщо після тестування вирішите лишитись на Claude
 * постійно — варто переглянути денні ліміти (PRO_DAILY_LIMIT/
 * ENTERPRISE_DAILY_LIMIT у lib/aiUsageLimit.ts) ще раз під нову ціну.
 */

const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY;
export const CLAUDE_MODEL = "claude-haiku-4-5-20251001";

export function isAnthropicConfigured(): boolean {
  return !!ANTHROPIC_API_KEY;
}

export type ClaudeMessage = { role: "user" | "assistant"; content: string };

export async function callClaude(params: {
  system?: string;
  messages: ClaudeMessage[];
  maxTokens: number;
}): Promise<string> {
  if (!ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY не налаштовано");
  }
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: params.maxTokens,
      ...(params.system ? { system: params.system } : {}),
      messages: params.messages,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Anthropic API ${res.status}: ${body}`);
  }

  const data = await res.json();
  // content — масив блоків (зазвичай один текстовий) за офіційним
  // форматом Messages API; шукаємо саме text-блок, а не покладаємось на
  // те, що [0] завжди текст (теоретично можуть бути інші типи блоків).
  const textBlock = (data.content ?? []).find((c: any) => c.type === "text");
  return textBlock?.text ?? data.content?.[0]?.text ?? "";
}
