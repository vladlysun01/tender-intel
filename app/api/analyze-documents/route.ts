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
import { checkAndRecordAiUsage, FREE_DAILY_LIMIT, updateAiUsageTokens } from "@/lib/aiUsageLimit";
import { callAiForTier } from "@/lib/ai-router";
import { describeTenderStatus } from "@/lib/tender-status-label";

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
      .select("title, status, deadline")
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

    // Раніше AI бачив ЛИШЕ текст документів, без статусу/дедлайну тендеру
    // з нашої бази — тому міг дати "чистий" аналіз вимог для тендеру, який
    // насправді вже завершився чи де прийом заявок давно закрито (знайдено
    // користувачем 2026-09-19: "тендер вже пройшов ці всі мєлочі — на них
    // теж треба звертати увагу"). Тепер явно передаємо статус і дедлайн,
    // і вимагаємо позначити це в risks_notes, якщо подача вже закрита.
    const statusInfo = describeTenderStatus(tender.status, tender.deadline);

    const prompt = `Ти аналізуєш тендерну документацію українського державного тендеру "${tender.title}" з Prozorro, щоб допомогти компанії зрозуміти, чи варто і як подаватись.

Поточний статус тендеру в системі: ${statusInfo}

Ось витягнутий текст з документів тендеру:
${docText.combinedText}

Проаналізуй і дай відповідь СУВОРО у форматі JSON (без жодного тексту до чи після, без markdown-обгортки) з такими полями:
{
  "qualification_requirements": "Стисло, які кваліфікаційні вимоги висуваються до учасника (досвід, ліцензії, фінансові показники тощо). Якщо не знайдено — 'не вказано в документах'.",
  "required_documents": "Перелік документів, які потрібно подати разом із заявкою, одним текстом через кому або з нового рядка.",
  "checklist_items": ["Масив ОКРЕМИХ пунктів чекліста — те саме, що required_documents, але розбите на масив коротких рядків, один документ/дія на пункт (напр. 'Довідка про відсутність заборгованості', 'Копія ліцензії на вид діяльності'), без зайвих пояснень у самому пункті. Якщо документів не знайдено — порожній масив []."],
  "key_deadlines": "Ключові дедлайни/строки з тексту документів (не з полів системи, а саме з тексту — наприклад строк виконання робіт, гарантійний період).",
  "risks_notes": "Потенційні підводні камені чи незвичні умови, на які варто звернути увагу (нестандартні штрафи, дуже стислі строки, незвичні вимоги до забезпечення заявки тощо). Якщо нічого особливого не помічено — 'особливих ризиків не виявлено'.",
  "tailoring_flags": "ОКРЕМО від звичайних ризиків — ознаки того, що вимоги могли бути написані 'під' конкретного постачальника (не твердження про порушення, а статистичний сигнал для власної перевірки). Шукай конкретно: (1) вимога точної моделі/бренду товару без формулювання 'або еквівалент'; (2) вузькі технічні характеристики, яким відповідає лише один-два відомі продукти на ринку, без очевидного технічного обґрунтування; (3) вимога рідкісного сертифікату/ліцензії/досвіду співпраці саме з цим замовником без зрозумілої причини; (4) поєднання дуже короткого строку подачі заявки з довгим/детальним технічним завданням (типова ознака, що хтось уже знав умови заздалегідь). Якщо нічого з цього не знайдено — 'ознак заточки під конкретного постачальника не виявлено'."
}

ВАЖЛИВО: якщо зі статусу тендеру видно, що подача пропозицій уже закрита чи дедлайн уже минув — обов'язково зазнач це ПЕРШИМ реченням у risks_notes (наприклад "Подача пропозицій уже закрита (статус: ...) — цей аналіз лише для довідки, а не для підготовки заявки."), перш ніж переходити до інших ризиків з тексту документів.

Пиши українською, стисло і по суті, без води. Не вигадуй те, чого немає в тексті.

Відповідай ЛИШЕ JSON-об'єктом, без жодного тексту до чи після, без markdown-обгортки (без \`\`\`json).`;

    let rawText: string;
    try {
      const result = await callAiForTier(usage.tier, { messages: [{ role: "user", content: prompt }], maxTokens: 4000 });
      rawText = result.text;
      await updateAiUsageTokens(supabaseAdmin, usage.usageRowId, result.inputTokens, result.outputTokens, result.provider);
    } catch (err: any) {
      console.error("AI API помилка (analyze-documents):", err.message);
      return NextResponse.json({ error: "Помилка аналізу через AI" }, { status: 502 });
    }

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
          tailoring_flags: parsed.tailoring_flags ?? null,
          checklist_items: Array.isArray(parsed.checklist_items) ? parsed.checklist_items : null,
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
