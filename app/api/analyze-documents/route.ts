/**
 * app/api/analyze-documents/route.ts
 *
 * Читає РЕАЛЬНИЙ ЗМІСТ документів тендеру (не тільки метадані) — текст
 * .docx/.pdf файлів (через lib/document-text.ts, з кешем у
 * tender_document_text_cache) і прогонює через AI на структурований розбір:
 * кваліфікаційні вимоги, перелік обовʼязкових документів для подачі, ключові
 * дедлайни, потенційні ризики/підводні камені.
 *
 * Той самий кеш тексту використовує і /api/tender-chat — документи
 * качаються й парсяться лише один раз на тендер.
 *
 * Результат самого АНАЛІЗУ (не тексту) кешується окремо в
 * tender_document_analysis — повторний запит на той самий тендер без
 * force не б'є по AI повторно, віддає збережене.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getTenderDocumentText } from "@/lib/document-text";
import { checkAndRecordAiUsage, FREE_DAILY_LIMIT } from "@/lib/aiUsageLimit";

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(req: NextRequest) {
  try {
    const { tenderId, force } = await req.json();
    if (!tenderId) {
      return NextResponse.json({ error: "Відсутній tenderId" }, { status: 400 });
    }

    // Якщо аналіз вже є і force не переданий — віддаємо кешоване. НЕ рахуємо
    // проти ліміту — це лише читання з бази, жодного нового виклику AI.
    if (!force) {
      const { data: existing } = await supabaseAdmin
        .from("tender_document_analysis")
        .select("*")
        .eq("tender_id", tenderId)
        .maybeSingle();
      if (existing) {
        return NextResponse.json({ analysis: existing, cached: true });
      }
    }

    // Далі — СПРАВЖНІЙ виклик AI (новий аналіз чи примусовий force),
    // тому рахуємо проти безкоштовного ліміту саме тут.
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

    const { data: tender, error } = await supabaseAdmin
      .from("tenders")
      .select("title")
      .eq("id", tenderId)
      .single();

    if (error || !tender) {
      return NextResponse.json({ error: "Тендер не знайдено" }, { status: 404 });
    }

    const docText = await getTenderDocumentText(supabaseAdmin, tenderId, force);
    if (!docText) {
      return NextResponse.json(
        {
          error:
            "Не вдалось витягти текст із документів тендеру (можливо, лише скановані зображення без текстового шару чи файли підпису)",
        },
        { status: 422 }
      );
    }

    const prompt = `Ти аналізуєш тендерну документацію українського державного тендеру "${tender.title}" з Prozorro, щоб допомогти компанії зрозуміти, чи варто і як подаватись.

Ось витягнутий текст з документів тендеру:
${docText.combinedText}

Проаналізуй і дай відповідь СУВОРО у форматі JSON (без жодного тексту до чи після, без markdown-обгортки) з такими полями:
{
  "qualification_requirements": "Стисло, які кваліфікаційні вимоги висуваються до учасника (досвід, ліцензії, фінансові показники тощо). Якщо не знайдено — 'не вказано в документах'.",
  "required_documents": "Перелік документів, які потрібно подати разом із заявкою, одним текстом через кому або з нового рядка.",
  "key_deadlines": "Ключові дедлайни/строки з тексту документів (не з полів системи, а саме з тексту — наприклад строк виконання робіт, гарантійний період).",
  "risks_notes": "Потенційні підводні камені чи незвичні умови, на які варто звернути увагу (нестандартні штрафи, дуже стислі строки, незвичні вимоги до забезпечення заявки тощо). Якщо нічого особливого не помічено — 'особливих ризиків не виявлено'."
}

Пиши українською, стисло і по суті, без води. Не вигадуй те, чого немає в тексті.`;

    // ТИМЧАСОВО на Google Gemini (безкоштовний тариф через AI Studio) —
    // на Anthropic API немає балансу. Коли з'явиться — просто розкоментуй
    // блок нижче ("ANTHROPIC-ВЕРСІЯ") і закоментуй Gemini-блок замість нього.
    //
    // === ANTHROPIC-ВЕРСІЯ (закоментовано, поки немає балансу) ===
    // const anthropicRes = await fetch("https://api.anthropic.com/v1/messages", {
    //   method: "POST",
    //   headers: {
    //     "x-api-key": process.env.ANTHROPIC_API_KEY!,
    //     "anthropic-version": "2023-06-01",
    //     "Content-Type": "application/json",
    //   },
    //   body: JSON.stringify({
    //     model: "claude-sonnet-4-5",
    //     max_tokens: 1500,
    //     messages: [{ role: "user", content: prompt }],
    //   }),
    // });
    // if (!anthropicRes.ok) {
    //   const body = await anthropicRes.text();
    //   console.error("Anthropic API помилка:", body);
    //   return NextResponse.json({ error: "Помилка аналізу через AI" }, { status: 502 });
    // }
    // const anthropicData = await anthropicRes.json();
    // const rawText: string = anthropicData.content?.[0]?.text ?? "{}";
    // === КІНЕЦЬ ANTHROPIC-ВЕРСІЇ ===

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${process.env.GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json", // Gemini сам гарантує валідний JSON, без markdown-обгортки
            maxOutputTokens: 4000, // було 1500 — замало для тендерів з кількома документами, JSON обривався на середині
          },
        }),
      }
    );

    if (!geminiRes.ok) {
      const body = await geminiRes.text();
      console.error("Gemini API помилка:", body);
      return NextResponse.json({ error: "Помилка аналізу через AI" }, { status: 502 });
    }

    const geminiData = await geminiRes.json();
    const rawText: string = geminiData.candidates?.[0]?.content?.parts?.[0]?.text ?? "{}";

    let parsed: any;
    try {
      const cleaned = rawText.replace(/```json|```/g, "").trim();
      parsed = JSON.parse(cleaned);
    } catch (parseErr) {
      console.error("Не вдалось розпарсити відповідь AI:", rawText);
      return NextResponse.json({ error: "AI повернув некоректний формат, спробуй ще раз" }, { status: 502 });
    }

    const { data: saved, error: saveError } = await supabaseAdmin
      .from("tender_document_analysis")
      .upsert(
        {
          tender_id: tenderId,
          qualification_requirements: parsed.qualification_requirements ?? null,
          required_documents: parsed.required_documents ?? null,
          key_deadlines: parsed.key_deadlines ?? null,
          risks_notes: parsed.risks_notes ?? null,
          documents_analyzed: docText.documentsExtracted,
          raw_analysis: parsed,
          analyzed_at: new Date().toISOString(),
        },
        { onConflict: "tender_id" }
      )
      .select()
      .single();

    if (saveError) {
      console.error("Помилка збереження аналізу:", saveError);
      return NextResponse.json({ error: "Аналіз готовий, але не зберігся: " + saveError.message }, { status: 500 });
    }

    return NextResponse.json({ analysis: saved, cached: false });
  } catch (err: any) {
    console.error("analyze-documents помилка:", err);
    return NextResponse.json({ error: err.message ?? "Невідома помилка" }, { status: 500 });
  }
}
