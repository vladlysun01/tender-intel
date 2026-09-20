/**
 * lib/ai-router.ts
 *
 * Один виклик замість "if (tier === 'free') callGemini() else callClaude()"
 * у кожному з 5 AI-роутів — запит користувача 2026-09-20: free-тариф на
 * Gemini Flash (дешевше, "щоб не витрачати ресурси на тих, хто не хоче
 * платити"), Pro/Enterprise лишаються на Claude Haiku 4.5 (топова модель
 * як частина цінності платного тарифу).
 */

import { callClaude, type ClaudeMessage } from "./anthropic";
import { callGemini } from "./gemini";
import type { AiTier } from "./aiUsageLimit";

export type AiRouterResult = { text: string; inputTokens: number; outputTokens: number; provider: "claude" | "gemini" };

export async function callAiForTier(
  tier: AiTier,
  params: { system?: string; messages: ClaudeMessage[]; maxTokens: number }
): Promise<AiRouterResult> {
  if (tier === "free") {
    const r = await callGemini({ systemInstruction: params.system, messages: params.messages, maxTokens: params.maxTokens });
    return { text: r.text, inputTokens: r.inputTokens, outputTokens: r.outputTokens, provider: "gemini" };
  }
  const r = await callClaude(params);
  return { text: r.text, inputTokens: r.inputTokens, outputTokens: r.outputTokens, provider: "claude" };
}
