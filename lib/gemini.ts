/**
 * lib/gemini.ts
 *
 * Google Gemini Flash — знову в грі, але тепер СПЕЦІАЛЬНО для безкоштовного
 * тарифу (запит користувача 2026-09-20: "щоб не витрачати ресурси на тих,
 * хто не хоче платити" + попередити free-користувачів, що вони на іншій
 * моделі). Claude Haiku 4.5 (lib/anthropic.ts) лишається для Pro/Enterprise
 * — платні тарифи отримують топову модель, безкоштовний — Gemini Flash,
 * що ~3x дешевший за дію ($0.30/$2.50 проти $1/$5 за 1М вх./вих. токенів).
 *
 * Той самий REST-виклик generateContent, що використовувався тут ДО
 * повного переходу на Claude 2026-09-19 (b798629) — просто повертається
 * назад, тепер поруч із Claude, а не замість нього.
 */

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
export const GEMINI_MODEL = "gemini-flash-latest";

export function isGeminiConfigured(): boolean {
  return !!GEMINI_API_KEY;
}

export type GeminiMessage = { role: "user" | "assistant"; content: string };
export type GeminiResult = { text: string; inputTokens: number; outputTokens: number };

export async function callGemini(params: {
  systemInstruction?: string;
  messages: GeminiMessage[];
  maxTokens: number;
}): Promise<GeminiResult> {
  if (!GEMINI_API_KEY) {
    throw new Error("GEMINI_API_KEY не налаштовано");
  }
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...(params.systemInstruction ? { systemInstruction: { parts: [{ text: params.systemInstruction }] } } : {}),
        contents: params.messages.map((m) => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
        generationConfig: { maxOutputTokens: params.maxTokens },
      }),
    }
  );

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Gemini API ${res.status}: ${body}`);
  }

  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  return {
    text,
    inputTokens: data.usageMetadata?.promptTokenCount ?? 0,
    outputTokens: data.usageMetadata?.candidatesTokenCount ?? 0,
  };
}
