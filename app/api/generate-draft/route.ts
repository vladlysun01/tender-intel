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
 * ТИМЧАСОВО на Google Gemini (безкоштовний тариф через AI Studio) —
 * на Anthropic API немає балансу. GEMINI_API_KEY у .env, безкоштовно
 * на aistudio.google.com/apikey, без картки.
 * Коли зʼявиться баланс на Anthropic — розкоментуй ANTHROPIC-блок
 * нижче і закоментуй Gemini-блок замість нього.
 *
 * ROADMAP-06: якщо запит прийшов із заголовком Authorization (токен сесії
 * з lib/supabaseClient на фронтенді), зберігаємо чернетку в ai_bid_drafts —
 * щоб вона з'являлась у кабінеті користувача (/account), а не губилась
 * одразу після закриття вкладки. Без токена (чи з недійсним) — і так
 * повертаємо згенерований текст, просто нікуди не зберігаємо.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { fetchTenderDetails } from "@/lib/prozorro";
import { checkAndRecordAiUsage, FREE_DAILY_LIMIT } from "@/lib/aiUsageLimit";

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

    // Резолвимо користувача ОДРАЗУ (не лише в кінці для збереження) — потрібен
    // і для ліміту безкоштовних дій, і для прив'язки чернетки до акаунту.
    const authHeader = req.headers.get("authorization");
    let userId: string | null = null;
    if (authHeader?.startsWith("Bearer ")) {
      const { data: userData } = await supabaseAdmin.auth.getUser(authHeader.slice("Bearer ".length));
      userId = userData?.user?.id ?? null;
    }

    const usage = await checkAndRecordAiUsage(supabaseAdmin, req, "generate_draft", userId);
    if (!usage.allowed) {
      return NextResponse.json(
        {
          error: usage.isPro
            ? "Досягнуто щоденну технічну стелю AI-дій для цього акаунту. Якщо це реальне використання, а не збій — напиши нам."
            : `Досягнуто безкоштовний ліміт ${FREE_DAILY_LIMIT} чернеток на добу. Перейди на Pro для необмеженої генерації.`,
          limitReached: true,
        },
        { status: 429 }
      );
    }

    const { data: tender, error } = await supabaseAdmin
      .from("tenders")
      .select("title, category, cpv_code, estimated_value, currency, buyers(name, region)")
      .eq("id", tenderId)
      .single();

    if (error || !tender) {
      return NextResponse.json({ error: "Тендер не знайдено" }, { status: 404 });
    }

    // Опис/позиції/документи не зберігаємо в базі (щоб не роздувати сховище) —
    // тягнемо їх наживо з Prozorro саме зараз, під конкретний запит генерації.
    const raw: any = (await fetchTenderDetails(tenderId)) ?? {};
    const description = raw.description ?? "(опис відсутній у Prozorro)";
    const items = (raw.items ?? [])
      .map((it: any) => `- ${it.description ?? ""} (${it.classification?.description ?? ""}), к-сть: ${it.quantity ?? "?"} ${it.unit?.name ?? ""}`)
      .join("\n");
    const documents = (raw.documents ?? [])
      .map((d: any) => `- ${d.title ?? d.documentType} (${d.documentType})`)
      .join("\n");
    const buyerInfo: any = (tender as any).buyers;

    // Назва компанії з профілю (/account) — поле існувало, але ніде не
    // використовувалось (знайдено користувачем 2026-09-18). Найприродніше
    // застосування — саме тут: AI підставляє реальну назву учасника
    // замість плейсхолдера "[ВСТАВИТИ ПОВНЕ НАЙМЕНУВАННЯ УЧАСНИКА]".
    let companyName: string | null = null;
    if (userId) {
      const { data: profile } = await supabaseAdmin
        .from("user_profiles")
        .select("company_name")
        .eq("id", userId)
        .maybeSingle();
      companyName = profile?.company_name ?? null;
    }

    const prompt = `Ти допомагаєш українській компанії підготувати чернетку технічної пропозиції для участі в державному тендері на Prozorro.
${companyName ? `\nКомпанія-учасник (підставляй цю назву в чернетку замість плейсхолдера): ${companyName}\n` : ""}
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
    //     max_tokens: 2000,
    //     messages: [{ role: "user", content: prompt }],
    //   }),
    // });
    // if (!anthropicRes.ok) {
    //   const body = await anthropicRes.text();
    //   console.error("Anthropic API помилка:", body);
    //   return NextResponse.json({ error: "Помилка генерації через AI" }, { status: 502 });
    // }
    // const anthropicData = await anthropicRes.json();
    // const draftText = anthropicData.content?.[0]?.text ?? "Не вдалось згенерувати текст.";
    // === КІНЕЦЬ ANTHROPIC-ВЕРСІЇ ===

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${process.env.GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: 2000 },
        }),
      }
    );

    if (!geminiRes.ok) {
      const body = await geminiRes.text();
      console.error("Gemini API помилка:", body);
      return NextResponse.json({ error: "Помилка генерації через AI" }, { status: 502 });
    }

    const geminiData = await geminiRes.json();
    const draftText = geminiData.candidates?.[0]?.content?.parts?.[0]?.text ?? "Не вдалось згенерувати текст.";

    // userId вже зрезолвлено вище (там же, де й перевірка ліміту) —
    // не робимо повторний auth.getUser.
    if (userId) {
      await supabaseAdmin.from("ai_bid_drafts").insert({ tender_id: tenderId, user_id: userId, draft_content: draftText });
    }

    return NextResponse.json({ draft: draftText });
  } catch (err: any) {
    console.error("generate-draft помилка:", err);
    return NextResponse.json({ error: err.message ?? "Невідома помилка" }, { status: 500 });
  }
}
