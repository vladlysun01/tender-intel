/**
 * app/api/sale-lot-chat/route.ts
 *
 * "Запитай AI про лот" — той самий принцип, що /api/tender-chat, але для
 * аукціонів Prozorro.Продажі: контекст замість тендерних документів/питань
 * — опис лота, метод продажу, продавець, ставки учасників, попередні
 * спроби виставки (lot_group_id/attempt_number), плюс текст документів
 * лота (договір, повідомлення), якщо є.
 *
 * POST { lotId, message }
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getSaleLotDocumentText } from "@/lib/document-text";
import { checkAndRecordAiUsage, FREE_DAILY_LIMIT, updateAiUsageTokens } from "@/lib/aiUsageLimit";
import { callAiForTier } from "@/lib/ai-router";
import { TOPIC_GUARD_INSTRUCTION, looksLikeAbuseAttempt, ABUSE_REFUSAL_REPLY } from "@/lib/ai-topic-guard";

const supabaseAdmin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

const MAX_MESSAGE_LENGTH = 1500;
const MAX_HISTORY_TURNS = 20;
const DAILY_MESSAGE_LIMIT = 30;

function methodLabel(m: string | null): string {
  if (!m) return "—";
  if (/privatization/i.test(m)) return "Приватизація";
  if (/landrental/i.test(m)) return "Оренда землі";
  if (/lease/i.test(m)) return "Оренда майна";
  if (/railwaycargo/i.test(m)) return "Залізничні вантажі";
  if (/subsoil/i.test(m)) return "Надра";
  if (/sell/i.test(m)) return "Продаж майна";
  return m;
}

export async function POST(req: NextRequest) {
  try {
    const { lotId, message } = await req.json();
    if (!lotId || !message?.trim()) {
      return NextResponse.json({ error: "Відсутній lotId або текст повідомлення" }, { status: 400 });
    }
    if (message.length > MAX_MESSAGE_LENGTH) {
      return NextResponse.json({ error: `Повідомлення задовге (максимум ${MAX_MESSAGE_LENGTH} символів)` }, { status: 400 });
    }

    // Коротке замикання ДО виклику AI й ДО списання денного ліміту — див.
    // lib/ai-topic-guard.ts.
    if (looksLikeAbuseAttempt(message)) {
      const { data: saved } = await supabaseAdmin
        .from("sale_lot_chat_messages")
        .insert([
          { lot_id: lotId, role: "user", content: message },
          { lot_id: lotId, role: "assistant", content: ABUSE_REFUSAL_REPLY },
        ])
        .select("id, role, content, created_at");
      return NextResponse.json({ reply: ABUSE_REFUSAL_REPLY, messages: saved, saved: !!saved });
    }

    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count: usedToday } = await supabaseAdmin
      .from("sale_lot_chat_messages")
      .select("id", { count: "exact", head: true })
      .eq("lot_id", lotId)
      .eq("role", "user")
      .gte("created_at", since);

    if ((usedToday ?? 0) >= DAILY_MESSAGE_LIMIT) {
      return NextResponse.json({ error: `Досягнуто ліміт ${DAILY_MESSAGE_LIMIT} повідомлень на цей лот за добу. Спробуй завтра.` }, { status: 429 });
    }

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

    const { data: lot, error: lotError } = await supabaseAdmin
      .from("sale_lots")
      .select("title, description, selling_method, status, value_amount, currency, seller_name, region, locality, street_address, attempt_number, tender_period_end, auction_start")
      .eq("id", lotId)
      .single();

    if (lotError || !lot) {
      return NextResponse.json({ error: "Лот не знайдено" }, { status: 404 });
    }

    const { data: bids } = await supabaseAdmin
      .from("sale_lot_bids")
      .select("bidder_name, bid_amount, is_winner")
      .eq("lot_id", lotId)
      .order("bid_amount", { ascending: false });

    const docText = await getSaleLotDocumentText(supabaseAdmin, lotId);

    const { data: history } = await supabaseAdmin
      .from("sale_lot_chat_messages")
      .select("role, content")
      .eq("lot_id", lotId)
      .order("created_at", { ascending: true });

    const recentHistory = (history ?? []).slice(-MAX_HISTORY_TURNS);

    const bidsText =
      bids && bids.length > 0
        ? bids.map((b: any) => `- ${b.bidder_name ?? "—"}: ${b.bid_amount ?? "—"} ${lot.currency ?? "UAH"}${b.is_winner ? " (переможець)" : ""}`).join("\n")
        : "(ставок ще немає або торги не відбулись)";

    const systemInstruction = `Ти відповідаєш на питання про конкретний лот аукціону з Prozorro.Продажі (продаж/оренда державного чи комунального майна, землі, майна банкрутів). Відповідай СТИСЛО, українською, по суті. Спирайся тільки на дані нижче — якщо відповіді в них немає, чесно скажи "у даних лота цього не вказано", не вигадуй.

${TOPIC_GUARD_INSTRUCTION}

Дані лота:
- Назва: ${lot.title}
- Опис: ${lot.description ?? "—"}
- Метод продажу: ${methodLabel(lot.selling_method)}${lot.attempt_number ? ` (спроба №${lot.attempt_number})` : ""}
- Статус: ${lot.status ?? "—"}
- Стартова ціна: ${lot.value_amount ?? "—"} ${lot.currency ?? "UAH"}
- Продавець: ${lot.seller_name ?? "—"}
- Розташування: ${[lot.locality, lot.region].filter(Boolean).join(", ")} ${lot.street_address ?? ""}
- Прийом заявок до: ${lot.tender_period_end ?? "—"}
- Початок аукціону: ${lot.auction_start ?? "—"}

Учасники торгу:
${bidsText}

${docText ? `Текст документів лота:\n${docText.combinedText}` : "(текст документів лота недоступний — документи відсутні чи без текстового шару; відповідай лише на основі полів лота вище)"}`;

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
      console.error("AI API помилка (sale-lot-chat):", err.message);
      return NextResponse.json({ error: "Помилка відповіді AI, спробуй ще раз" }, { status: 502 });
    }

    const { data: saved, error: saveError } = await supabaseAdmin
      .from("sale_lot_chat_messages")
      .insert([
        { lot_id: lotId, role: "user", content: message },
        { lot_id: lotId, role: "assistant", content: reply },
      ])
      .select("id, role, content, created_at");

    if (saveError) {
      console.error("Помилка збереження чату лота:", saveError);
      return NextResponse.json({ reply, saved: false });
    }

    return NextResponse.json({ reply, messages: saved, saved: true });
  } catch (err: any) {
    console.error("sale-lot-chat помилка:", err);
    return NextResponse.json({ error: err.message ?? "Невідома помилка" }, { status: 500 });
  }
}
