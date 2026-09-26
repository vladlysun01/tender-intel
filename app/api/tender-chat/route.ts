/**
 * app/api/tender-chat/route.ts
 *
 * ROADMAP-01: "Запитай AI про тендер" — вільний діалог по конкретній
 * закупівлі (умови оплати, вимоги, дедлайни тощо), на основі тексту її
 * документів (lib/document-text.ts, той самий кеш, що й analyze-documents)
 * та основних полів тендеру з бази.
 *
 * POST { tenderId, message } — нове повідомлення, повертає відповідь AI.
 * Історію переписки читає сама сторінка напряму з Supabase (anon-ключ,
 * public read policy на tender_chat_messages) — так само, як інші дані
 * на картці тендеру.
 *
 * ТИМЧАСОВО на Google Gemini (systemInstruction + багатоходовий contents) —
 * той самий підхід, що в generate-draft і analyze-documents, з тих самих
 * причин (немає балансу на Anthropic API).
 *
 * Ліміт повідомлень: поки нема повноцінної авторизації/тарифів (ROADMAP-01,
 * пункт "ліміт для free-тарифу" чекає на логін), обмежуємо по tender_id —
 * захист від зловживань і непередбачуваних рахунків за AI, не справжній
 * per-user ліміт.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getTenderDocumentText } from "@/lib/document-text";
import { checkAndRecordAiUsage, FREE_DAILY_LIMIT, updateAiUsageTokens } from "@/lib/aiUsageLimit";
import { callAiForTier } from "@/lib/ai-router";
import { TOPIC_GUARD_INSTRUCTION, looksLikeAbuseAttempt, ABUSE_REFUSAL_REPLY } from "@/lib/ai-topic-guard";

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const MAX_MESSAGE_LENGTH = 1500;
const MAX_HISTORY_TURNS = 20; // скільки попередніх повідомлень підмішувати в контекст AI
const DAILY_MESSAGE_LIMIT = 30; // повідомлень користувача на тендер за 24 години

export async function POST(req: NextRequest) {
  try {
    const { tenderId, message } = await req.json();
    if (!tenderId || !message?.trim()) {
      return NextResponse.json({ error: "Відсутній tenderId або текст повідомлення" }, { status: 400 });
    }
    if (message.length > MAX_MESSAGE_LENGTH) {
      return NextResponse.json(
        { error: `Повідомлення задовге (максимум ${MAX_MESSAGE_LENGTH} символів)` },
        { status: 400 }
      );
    }

    // Коротке замикання ДО виклику AI й ДО списання денного ліміту — див.
    // lib/ai-topic-guard.ts. Зберігаємо в історію, як і звичайну відповідь,
    // щоб діалог на сторінці лишався послідовним.
    if (looksLikeAbuseAttempt(message)) {
      const { data: saved } = await supabaseAdmin
        .from("tender_chat_messages")
        .insert([
          { tender_id: tenderId, role: "user", content: message },
          { tender_id: tenderId, role: "assistant", content: ABUSE_REFUSAL_REPLY },
        ])
        .select("id, role, content, created_at");
      return NextResponse.json({ reply: ABUSE_REFUSAL_REPLY, messages: saved, saved: !!saved });
    }

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count: usedToday } = await supabaseAdmin
      .from("tender_chat_messages")
      .select("id", { count: "exact", head: true })
      .eq("tender_id", tenderId)
      .eq("role", "user")
      .gte("created_at", since);

    if ((usedToday ?? 0) >= DAILY_MESSAGE_LIMIT) {
      return NextResponse.json(
        { error: `Досягнуто ліміт ${DAILY_MESSAGE_LIMIT} повідомлень на цей тендер за добу. Спробуй завтра.` },
        { status: 429 }
      );
    }

    // Той самий per-user безкоштовний ліміт, що й у generate-draft/
    // analyze-documents (знайдено відсутнім тут під час аудиту безпеки
    // 2026-09-18) — per-tender ліміт вище захищає від зловживань одним
    // тендером, але не дає жодного стимулу платити за Pro.
    const authHeader = req.headers.get("authorization");
    let userId: string | null = null;
    if (authHeader?.startsWith("Bearer ")) {
      const { data: userData } = await supabaseAdmin.auth.getUser(authHeader.slice("Bearer ".length));
      userId = userData?.user?.id ?? null;
    }
    const usage = await checkAndRecordAiUsage(supabaseAdmin, req, "tender_chat", userId);
    if (!usage.allowed) {
      return NextResponse.json(
        {
          error: usage.isPro
            ? "Досягнуто щоденну технічну стелю AI-дій для цього акаунту. Якщо це реальне використання, а не збій — напиши нам."
            : `Досягнуто безкоштовний ліміт ${FREE_DAILY_LIMIT} AI-дій на добу. Перейди на Pro для необмеженого доступу.`,
          limitReached: true,
        },
        { status: 429 }
      );
    }

    const { data: tender, error: tenderError } = await supabaseAdmin
      .from("tenders")
      .select("title, category, cpv_code, estimated_value, currency, buyers(name, region)")
      .eq("id", tenderId)
      .single();

    if (tenderError || !tender) {
      return NextResponse.json({ error: "Тендер не знайдено" }, { status: 404 });
    }

    const docText = await getTenderDocumentText(supabaseAdmin, tenderId);
    const buyerInfo: any = (tender as any).buyers;

    const { data: history } = await supabaseAdmin
      .from("tender_chat_messages")
      .select("role, content")
      .eq("tender_id", tenderId)
      .order("created_at", { ascending: true });

    const recentHistory = (history ?? []).slice(-MAX_HISTORY_TURNS);

    const systemInstruction = `Ти відповідаєш на питання про конкретний державний тендер з Prozorro. Відповідай СТИСЛО, українською, по суті. Спирайся тільки на дані нижче — якщо відповіді в них немає, чесно скажи "у документах/даних тендеру цього не вказано", не вигадуй.

${TOPIC_GUARD_INSTRUCTION}

Дані тендеру:
- Назва: ${tender.title}
- Категорія: ${tender.category ?? "—"} (CPV ${tender.cpv_code ?? "—"})
- Замовник: ${buyerInfo?.name ?? "—"}, регіон: ${buyerInfo?.region ?? "—"}
- Очікувана вартість: ${tender.estimated_value ?? "—"} ${tender.currency ?? "UAH"}

${docText ? `Текст документів тендеру:\n${docText.combinedText}` : "(текст документів тендеру недоступний для аналізу — скановані файли без текстового шару або документи відсутні; відповідай лише на основі полів тендеру вище)"}`;

    let reply: string;
    try {
      const result = await callAiForTier(usage.tier, {
        system: systemInstruction,
        messages: [
          ...recentHistory.map((m: any) => ({ role: m.role === "assistant" ? ("assistant" as const) : ("user" as const), content: m.content })),
          { role: "user", content: message },
        ],
        maxTokens: 1000,
      });
      reply = result.text || "Не вдалось згенерувати відповідь.";
      await updateAiUsageTokens(supabaseAdmin, usage.usageRowId, result.inputTokens, result.outputTokens, result.provider);
    } catch (err: any) {
      console.error("AI API помилка (tender-chat):", err.message);
      return NextResponse.json({ error: "Помилка відповіді AI, спробуй ще раз" }, { status: 502 });
    }

    const { data: saved, error: saveError } = await supabaseAdmin
      .from("tender_chat_messages")
      .insert([
        { tender_id: tenderId, role: "user", content: message },
        { tender_id: tenderId, role: "assistant", content: reply },
      ])
      .select("id, role, content, created_at");

    if (saveError) {
      console.error("Помилка збереження чату:", saveError);
      // відповідь є, просто не зберіглась історія — все одно повертаємо її користувачу
      return NextResponse.json({ reply, saved: false });
    }

    return NextResponse.json({ reply, messages: saved, saved: true });
  } catch (err: any) {
    console.error("tender-chat помилка:", err);
    return NextResponse.json({ error: err.message ?? "Невідома помилка" }, { status: 500 });
  }
}
