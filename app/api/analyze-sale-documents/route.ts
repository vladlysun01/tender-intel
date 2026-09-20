/**
 * app/api/analyze-sale-documents/route.ts
 *
 * Той самий принцип, що /api/analyze-documents, але для лотів
 * Prozorro.Продажі: документи інші за природою (договір оренди/купівлі-
 * продажу, повідомлення про умови) — тому й поля аналізу інші (не
 * "кваліфікаційні вимоги учасника тендеру", а умови самого договору).
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSaleLotDocumentText } from "@/lib/document-text";
import { checkAndRecordAiUsage, FREE_DAILY_LIMIT, updateAiUsageTokens } from "@/lib/aiUsageLimit";
import { callAiForTier } from "@/lib/ai-router";
import { describeSaleLotStatus } from "@/lib/tender-status-label";

const supabaseAdmin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

export async function POST(req: NextRequest) {
  try {
    const { lotId, force } = await req.json();
    if (!lotId) {
      return NextResponse.json({ error: "Відсутній lotId" }, { status: 400 });
    }

    if (!force) {
      const { data: existing } = await supabaseAdmin
        .from("sale_lot_document_analysis")
        .select("*")
        .eq("lot_id", lotId)
        .maybeSingle();
      if (existing) {
        return NextResponse.json({ analysis: existing, cached: true });
      }
    }

    const authHeader = req.headers.get("authorization");
    let userId: string | null = null;
    if (authHeader?.startsWith("Bearer ")) {
      const { data: userData } = await supabaseAdmin.auth.getUser(authHeader.slice("Bearer ".length));
      userId = userData?.user?.id ?? null;
    }
    const usage = await checkAndRecordAiUsage(supabaseAdmin, req, "analyze_documents", userId);
    if (!usage.allowed) {
      return NextResponse.json(
        {
          error: usage.isPro
            ? "Досягнуто щоденну технічну стелю AI-дій для цього акаунту. Якщо це реальне використання, а не збій — напиши нам."
            : `Досягнуто безкоштовний ліміт ${FREE_DAILY_LIMIT} AI-аналізів на добу. Перейди на Pro для необмеженого аналізу.`,
          limitReached: true,
        },
        { status: 429 }
      );
    }

    const { data: lot, error } = await supabaseAdmin
      .from("sale_lots")
      .select("title, status, tender_period_end")
      .eq("id", lotId)
      .single();
    if (error || !lot) {
      return NextResponse.json({ error: "Лот не знайдено" }, { status: 404 });
    }

    const docText = await getSaleLotDocumentText(supabaseAdmin, lotId, force);
    if (!docText) {
      return NextResponse.json(
        { error: "Не вдалось витягти текст із документів лота (можливо, лише скановані зображення без текстового шару чи документи відсутні)" },
        { status: 422 }
      );
    }

    // Той самий фікс, що в analyze-documents — статус/дедлайн лота в
    // промпт, щоб AI позначав уже закриті/завершені лоти замість
    // видавати "чистий" аналіз умов так, ніби заявку ще можна подати.
    const statusInfo = describeSaleLotStatus(lot.status, lot.tender_period_end);

    const prompt = `Ти аналізуєш документи лота аукціону "${lot.title}" з Prozorro.Продажі (продаж/оренда державного чи комунального майна), щоб допомогти потенційному учаснику зрозуміти умови до подачі заявки.

Поточний статус лота в системі: ${statusInfo}

Ось витягнутий текст з документів лота:
${docText.combinedText}

Проаналізуй і дай відповідь СУВОРО у форматі JSON (без жодного тексту до чи після, без markdown-обгортки) з такими полями:
{
  "summary": "Стислий підсумок — що саме продається/здається в оренду, в якому стані, з якими обмеженнями (якщо є).",
  "key_terms": "Ключові умови договору: строк оренди, цільове призначення, обмеження на використання, умови оплати, індексація тощо.",
  "risks_notes": "Потенційні підводні камені (обтяження, наявність орендарів/боржників, нестандартні штрафи, короткий строк). Якщо нічого не помічено — 'особливих ризиків не виявлено'."
}

ВАЖЛИВО: якщо зі статусу лота видно, що подача заявок уже закрита чи дедлайн уже минув — обов'язково зазнач це ПЕРШИМ реченням у risks_notes, перш ніж переходити до інших ризиків з тексту документів.

Пиши українською, стисло і по суті. Не вигадуй те, чого немає в тексті.

Відповідай ЛИШЕ JSON-об'єктом, без жодного тексту до чи після, без markdown-обгортки (без \`\`\`json).`;

    let rawText: string;
    try {
      const result = await callAiForTier(usage.tier, { messages: [{ role: "user", content: prompt }], maxTokens: 3000 });
      rawText = result.text;
      await updateAiUsageTokens(supabaseAdmin, usage.usageRowId, result.inputTokens, result.outputTokens, result.provider);
    } catch (err: any) {
      console.error("AI API помилка (analyze-sale-documents):", err.message);
      return NextResponse.json({ error: "Помилка аналізу через AI" }, { status: 502 });
    }

    let parsed: any;
    try {
      parsed = JSON.parse(rawText.replace(/```json|```/g, "").trim());
    } catch {
      console.error("Не вдалось розпарсити відповідь AI:", rawText);
      return NextResponse.json({ error: "AI повернув некоректний формат, спробуй ще раз" }, { status: 502 });
    }

    const { data: saved, error: saveError } = await supabaseAdmin
      .from("sale_lot_document_analysis")
      .upsert(
        {
          lot_id: lotId,
          summary: parsed.summary ?? null,
          key_terms: parsed.key_terms ?? null,
          risks_notes: parsed.risks_notes ?? null,
          documents_analyzed: docText.documentsExtracted,
          raw_analysis: parsed,
          analyzed_at: new Date().toISOString(),
        },
        { onConflict: "lot_id" }
      )
      .select()
      .single();

    if (saveError) {
      console.error("Помилка збереження аналізу лота:", saveError);
      return NextResponse.json({ error: "Аналіз готовий, але не зберігся: " + saveError.message }, { status: 500 });
    }

    return NextResponse.json({ analysis: saved, cached: false });
  } catch (err: any) {
    console.error("analyze-sale-documents помилка:", err);
    return NextResponse.json({ error: err.message ?? "Невідома помилка" }, { status: 500 });
  }
}
