/**
 * app/api/generate-draft/route.ts
 *
 * Наш диференціатор: жоден конкурент (YouControl, Clarity, zakupki.pro)
 * не готує чернетку самої заявки — тільки дані про тендер. Тут AI бере
 * інформацію про тендер (назву, категорію, суму, опис, документи) і
 * генерує структуровану чернетку технічної пропозиції.
 *
 * ВАЖЛИВО: це чернетка для пришвидшення роботи, НЕ готовий до подачі
 * документ без юридичної перевірки — це чітко зазначено і в промпті,
 * і в самому UI.
 *
 * Потребує ANTHROPIC_API_KEY у .env (той самий, що для звичайного
 * доступу до Claude API — platform.claude.com)
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(req: NextRequest) {
  try {
    const { tenderId } = await req.json();
    if (!tenderId) {
      return NextResponse.json({ error: "Відсутній tenderId" }, { status: 400 });
    }

    const { data: tender, error } = await supabaseAdmin
      .from("tenders")
      .select("title, category, cpv_code, estimated_value, currency, raw_data, buyers(name, region)")
      .eq("id", tenderId)
      .single();

    if (error || !tender) {
      return NextResponse.json({ error: "Тендер не знайдено" }, { status: 404 });
    }

    const raw: any = tender.raw_data ?? {};
    const description = raw.description ?? "(опис відсутній у Prozorro)";
    const items = (raw.items ?? [])
      .map((it: any) => `- ${it.description ?? ""} (${it.classification?.description ?? ""}), к-сть: ${it.quantity ?? "?"} ${it.unit?.name ?? ""}`)
      .join("\n");
    const documents = (raw.documents ?? [])
      .map((d: any) => `- ${d.title ?? d.documentType} (${d.documentType})`)
      .join("\n");
    const buyerInfo: any = (tender as any).buyers;

    const prompt = `Ти допомагаєш українській компанії підготувати чернетку технічної пропозиції для участі в державному тендері на Prozorro.

Дані тендеру:
- Назва: ${tender.title}
- Категорія: ${tender.category ?? "—"} (CPV ${tender.cpv_code ?? "—"})
- Замовник: ${buyerInfo?.name ?? "—"}, регіон: ${buyerInfo?.region ?? "—"}
- Очікувана вартість: ${tender.estimated_value ?? "—"} ${tender.currency ?? "UAH"}
- Опис: ${description}

Предмет закупівлі (позиції):
${items || "(деталізація позицій відсутня)"}

Документи тендеру, додані замовником (для довідки, які розділи очікуються):
${documents || "(перелік документів відсутній у даних)"}

Згенеруй структуровану ЧЕРНЕТКУ технічної пропозиції українською мовою, яку компанія зможе доопрацювати під себе. Включи розділи:
1. Загальний опис пропозиції
2. Відповідність технічним вимогам (структуровано по позиціях, якщо вони є)
3. Строки виконання/поставки (типова пропозиція, з приміткою "уточнити")
4. Гарантійні зобов'язання (стандартне формулювання)
5. Примітка, які поля/цифри компанії обов'язково потрібно підставити самостійно (ціна, конкретні строки, реквізити)

Не вигадуй конкретних цін чи строків — став плейсхолдери на кшталт [ВСТАВИТИ СУМУ]. Пиши by-the-book діловою мовою, без зайвої води.`;

    const anthropicRes = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": process.env.ANTHROPIC_API_KEY!,
        "anthropic-version": "2023-06-01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-sonnet-4-5",
        max_tokens: 2000,
        messages: [{ role: "user", content: prompt }],
      }),
    });

    if (!anthropicRes.ok) {
      const body = await anthropicRes.text();
      console.error("Anthropic API помилка:", body);
      return NextResponse.json({ error: "Помилка генерації через AI" }, { status: 502 });
    }

    const anthropicData = await anthropicRes.json();
    const draftText = anthropicData.content?.[0]?.text ?? "Не вдалось згенерувати текст.";

    return NextResponse.json({ draft: draftText });
  } catch (err: any) {
    console.error("generate-draft помилка:", err);
    return NextResponse.json({ error: err.message ?? "Невідома помилка" }, { status: 500 });
  }
}
