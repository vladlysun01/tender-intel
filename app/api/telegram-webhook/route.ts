/**
 * app/api/telegram-webhook/route.ts
 *
 * Приймає update'и від @tender_intel_newsBot (2026-09-25, лівер 9) —
 * повністю самодостатній флоу ВСЕРЕДИНІ Telegram, без прив'язки до
 * акаунту сайту: категорія (CPV_DIVISIONS, довідник з /category) →
 * регіон (REGIONS) → мінімальна сума → рядок у email_subscriptions
 * (email=null, telegram_chat_id=chat.id).
 *
 * Без окремого стейту "на чому зупинився" — кожен наступний крок кодує
 * ВЕСЬ попередній вибір прямо у своєму callback_data (включно з id
 * рядка підписки — "new" для нової, або її uuid при редагуванні тим
 * самим флоу), тому нема потреби в таблиці "чернетка підписки".
 *
 * Редагування/видалення (запит користувача 2026-09-25) — /filters
 * шле по ОКРЕМОМУ повідомленню на кожен активний фільтр із двома
 * кнопками (✏️ Редагувати проганяє той самий флоу вибору з id уже
 * існуючого рядка — UPDATE замість INSERT в кінці; 🗑 Видалити —
 * одразу). Кожен UPDATE/DELETE фільтрує ще й telegram_chat_id —
 * навіть якщо хтось підмінить callback_data, чужий рядок не займе.
 *
 * Дедуплікація/розсилка сама — вже робочий cron check-alerts.ts,
 * розширений цієї ж ночі надсилати і в Telegram, коли є telegram_chat_id.
 *
 * Персистентне меню — три кнопки під полем вводу (➕ Новий фільтр /
 * 📋 Мої фільтри / 🔕 Відписатись), тап шле текст кнопки як звичайне
 * повідомлення, оброблюється нарівні з /start, /filters, /stop. Плюс
 * setMyCommands (зареєстровано напряму через Telegram API, не з коду)
 * — дає "/" автодоповнення і кнопку ☰.
 *
 * ROADMAP-14 (2026-09-26) — AI-асистент прямо в цьому ж боті: сторінка
 * тендера/лота на сайті дає посилання-deep-link (?start=ask_<id> чи
 * saleask_<id>), бот запам'ятовує контекст у telegram_ai_context (один
 * активний на chat_id) і далі трактує звичайний текст як питання до AI —
 * той самий пайплайн, що /api/tender-chat й /api/sale-lot-chat, та сама
 * спільна історія повідомлень. Причина зробити саме зараз — перевірка
 * конкурентів показала, що Zakupivli.Pro вже має AI-асистента "Закупайко"
 * в Telegram; наш бот до цього вмів лише сповіщення за критеріями.
 */

import { createClient } from "@supabase/supabase-js";
import { CPV_DIVISIONS } from "@/lib/cpvDivisions";
import { REGIONS } from "@/lib/regions";
import {
  tgSendMessage,
  tgEditMessageText,
  tgAnswerCallbackQuery,
  tgSendChatAction,
  tgSendLongMessage,
  escapeTgHtml,
  type InlineKeyboard,
  type TgReplyMarkup,
} from "@/lib/telegramBot";
import { getTenderDocumentText, getSaleLotDocumentText } from "@/lib/document-text";
import { checkAndRecordTelegramAiUsage, updateAiUsageTokens, FREE_DAILY_LIMIT } from "@/lib/aiUsageLimit";
import { callAiForTier } from "@/lib/ai-router";
import { TOPIC_GUARD_INSTRUCTION, looksLikeAbuseAttempt, ABUSE_REFUSAL_REPLY } from "@/lib/ai-topic-guard";

const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

const WEBHOOK_SECRET = process.env.TELEGRAM_WEBHOOK_SECRET;

const BTN_NEW = "➕ Новий фільтр";
const BTN_FILTERS = "📋 Мої фільтри";
const BTN_STOP = "🔕 Відписатись";

const MAIN_MENU: TgReplyMarkup = { keyboard: [[BTN_NEW], [BTN_FILTERS, BTN_STOP]], resize_keyboard: true };

// "new" — рядка ще нема, наступний крок робить INSERT; будь-яке інше
// значення — uuid рядка, що редагується (UPDATE в кінці замість INSERT).
const NEW = "new";

const MIN_VALUE_OPTIONS: { label: string; amount: number }[] = [
  { label: "Без обмежень", amount: 0 },
  { label: "від 20 000 ₴", amount: 20000 },
  { label: "від 100 000 ₴", amount: 100000 },
  { label: "від 500 000 ₴", amount: 500000 },
  { label: "від 1 000 000 ₴", amount: 1000000 },
];

function fmtMoney(n: number): string {
  return new Intl.NumberFormat("uk-UA").format(n) + " ₴";
}

function catLabel(code: string | null): string {
  if (!code || code === "all") return "усі категорії";
  return CPV_DIVISIONS.find((d) => d.code === code)?.label ?? code;
}

function categoryKeyboard(id: string): InlineKeyboard {
  return [
    [{ text: "🔔 Усі категорії", callback_data: `cat:${id}:all` }],
    ...CPV_DIVISIONS.map((d) => [{ text: d.label, callback_data: `cat:${id}:${d.code}` }]),
  ];
}

function regionKeyboard(id: string, catCode: string): InlineKeyboard {
  return [
    [{ text: "🌍 Вся Україна", callback_data: `reg:${id}:${catCode}:all` }],
    ...REGIONS.map((r, idx) => [{ text: r, callback_data: `reg:${id}:${catCode}:${idx}` }]),
  ];
}

function minValueKeyboard(id: string, catCode: string, regionArg: string): InlineKeyboard {
  return MIN_VALUE_OPTIONS.map((o) => [{ text: o.label, callback_data: `minval:${id}:${catCode}:${regionArg}:${o.amount}` }]);
}

function regionLabel(regionArg: string): string {
  if (regionArg === "all") return "вся Україна";
  return REGIONS[Number(regionArg)] ?? "вся Україна";
}

async function handleStart(chatId: number, greet: boolean) {
  // Персистентне меню шлеться ОКРЕМИМ повідомленням — reply_markup у
  // Telegram приймає або inline-клавіатуру, або persistent-клавіатуру,
  // не обидві одразу на одному повідомленні.
  if (greet) {
    await tgSendMessage(
      chatId,
      "👋 Привіт! Я бот <b>Tender Intel</b> — надсилаю нові тендери Prozorro за твоїми критеріями миттєво, щойно вони з'являються.",
      MAIN_MENU
    );
  }
  await tgSendMessage(chatId, "Обери категорію:", { inline_keyboard: categoryKeyboard(NEW) });
}

async function handleStop(chatId: number) {
  const { data } = await supabase
    .from("email_subscriptions")
    .update({ is_active: false })
    .eq("telegram_chat_id", chatId)
    .eq("is_active", true)
    .select("id");
  const count = data?.length ?? 0;
  await tgSendMessage(
    chatId,
    count > 0 ? `🔕 Відписано від ${count} ${count === 1 ? "фільтра" : "фільтрів"}.` : "У тебе й так немає активних підписок.",
    MAIN_MENU
  );
}

async function handleFilters(chatId: number) {
  const { data } = await supabase
    .from("email_subscriptions")
    .select("id, cpv_prefix, region, min_value")
    .eq("telegram_chat_id", chatId)
    .eq("is_active", true)
    .order("created_at", { ascending: true });

  if (!data || data.length === 0) {
    await tgSendMessage(chatId, "Немає активних фільтрів.", MAIN_MENU);
    return;
  }

  await tgSendMessage(chatId, `<b>Твої активні фільтри (${data.length}):</b>`, MAIN_MENU);
  for (const s of data) {
    const text = `${escapeTgHtml(catLabel(s.cpv_prefix))} · ${escapeTgHtml(s.region ?? "вся Україна")}${
      s.min_value ? ` · від ${escapeTgHtml(fmtMoney(s.min_value))}` : ""
    }`;
    await tgSendMessage(chatId, text, {
      inline_keyboard: [
        [
          { text: "✏️ Редагувати", callback_data: `editstart:${s.id}` },
          { text: "🗑 Видалити", callback_data: `del:${s.id}` },
        ],
      ],
    });
  }
}

async function handleEditStart(chatId: number, messageId: number, id: string) {
  await tgEditMessageText(chatId, messageId, "Редагування фільтра — обери категорію:", categoryKeyboard(id));
}

async function handleDelete(chatId: number, messageId: number, id: string) {
  const { error } = await supabase.from("email_subscriptions").delete().eq("id", id).eq("telegram_chat_id", chatId);
  await tgEditMessageText(chatId, messageId, error ? "⚠️ Не вдалось видалити, спробуй ще раз." : "🗑 Фільтр видалено.");
}

async function handleCategoryPick(chatId: number, messageId: number, id: string, catCode: string) {
  await tgEditMessageText(chatId, messageId, `Категорія: <b>${escapeTgHtml(catLabel(catCode))}</b>\n\nТепер обери регіон:`, regionKeyboard(id, catCode));
}

async function handleRegionPick(chatId: number, messageId: number, id: string, catCode: string, regionArg: string) {
  await tgEditMessageText(
    chatId,
    messageId,
    `Категорія: <b>${escapeTgHtml(catLabel(catCode))}</b>\nРегіон: <b>${escapeTgHtml(regionLabel(regionArg))}</b>\n\nМінімальна сума тендера?`,
    minValueKeyboard(id, catCode, regionArg)
  );
}

async function handleMinValuePick(chatId: number, messageId: number, id: string, catCode: string, regionArg: string, amountStr: string) {
  const cpv_prefix = catCode === "all" ? null : catCode;
  const region = regionArg === "all" ? null : REGIONS[Number(regionArg)] ?? null;
  const min_value = Number(amountStr) > 0 ? Number(amountStr) : null;

  // Ownership-фільтр (.eq("telegram_chat_id", chatId)) на UPDATE — навіть
  // якщо хтось підмінить callback_data чужим id, апдейтне лише СВІЙ рядок
  // (0 змінених рядків — не помилка на рівні PostgREST, просто нема ефекту).
  const { error } =
    id === NEW
      ? await supabase.from("email_subscriptions").insert({ telegram_chat_id: chatId, cpv_prefix, region, min_value, frequency: "instant", is_active: true })
      : await supabase.from("email_subscriptions").update({ cpv_prefix, region, min_value }).eq("id", id).eq("telegram_chat_id", chatId);

  if (error) {
    console.error("Не вдалось зберегти telegram-підписку:", error);
    await tgEditMessageText(chatId, messageId, "⚠️ Не вдалось зберегти фільтр, спробуй ще раз.");
    return;
  }

  await tgEditMessageText(
    chatId,
    messageId,
    `✅ Готово! Надсилатиму нові тендери:\n<b>${escapeTgHtml(catLabel(catCode))}</b> · ${escapeTgHtml(regionLabel(regionArg))}${
      min_value ? ` · від ${escapeTgHtml(fmtMoney(min_value))}` : ""
    }`,
    [[{ text: "➕ Додати ще один фільтр", callback_data: "newfilter" }]]
  );
}

// ==========================================================================
// ROADMAP-14: AI-асистент у Telegram ("Запитай AI про тендер/лот" прямо в
// боті) — наздогнати "Закупайко" від Zakupivli.Pro. Вхід — deep-link із
// сайту (t.me/tender_intel_newsBot?start=ask_<id> чи saleask_<id>), а не
// вільний пошук: MVP свідомо прив'язаний до конкретного тендера/лота, який
// користувач уже дивиться на сайті, а не намагається розпізнати довільний
// текст. Один активний контекст на chat_id — telegram_ai_context.
// ==========================================================================

const AI_END_BUTTON: TgReplyMarkup = { inline_keyboard: [[{ text: "❌ Завершити AI-чат", callback_data: "aiend" }]] };

async function getAiContext(chatId: number): Promise<{ kind: "tender" | "sale_lot"; targetId: string } | null> {
  const { data } = await supabase.from("telegram_ai_context").select("kind, target_id").eq("chat_id", chatId).maybeSingle();
  return data ? { kind: data.kind, targetId: data.target_id } : null;
}

async function setAiContext(chatId: number, kind: "tender" | "sale_lot", targetId: string) {
  await supabase.from("telegram_ai_context").upsert({ chat_id: chatId, kind, target_id: targetId, updated_at: new Date().toISOString() });
}

async function clearAiContext(chatId: number) {
  await supabase.from("telegram_ai_context").delete().eq("chat_id", chatId);
}

function saleMethodLabel(m: string | null): string {
  if (!m) return "—";
  if (/privatization/i.test(m)) return "Приватизація";
  if (/landrental/i.test(m)) return "Оренда землі";
  if (/lease/i.test(m)) return "Оренда майна";
  if (/sell/i.test(m)) return "Продаж майна";
  return m;
}

// deep-link payload з /start ask_<id> чи /start saleask_<id> — Telegram
// передає його як текст "/start <payload>" (побудова посилання: сторінка
// тендера/лота на сайті → кнопка "🤖 Запитати в Telegram").
async function handleStartPayload(chatId: number, payload: string) {
  if (payload.startsWith("ask_")) {
    const tenderId = payload.slice(4);
    const { data: tender } = await supabase.from("tenders").select("id, title").eq("id", tenderId).maybeSingle();
    if (!tender) {
      await tgSendMessage(chatId, "⚠️ Тендер не знайдено — можливо, посилання застаріло.", MAIN_MENU);
      return;
    }
    await setAiContext(chatId, "tender", tenderId);
    await tgSendMessage(
      chatId,
      `🤖 Готовий відповідати на питання про тендер:\n<b>${escapeTgHtml(tender.title)}</b>\n\nНапиши питання — умови оплати, вимоги, дедлайни тощо. Коли завершиш — тисни кнопку нижче чи просто /start.`,
      AI_END_BUTTON
    );
    return;
  }
  if (payload.startsWith("saleask_")) {
    const lotId = payload.slice(8);
    const { data: lot } = await supabase.from("sale_lots").select("id, title").eq("id", lotId).maybeSingle();
    if (!lot) {
      await tgSendMessage(chatId, "⚠️ Лот не знайдено — можливо, посилання застаріло.", MAIN_MENU);
      return;
    }
    await setAiContext(chatId, "sale_lot", lotId);
    await tgSendMessage(
      chatId,
      `🤖 Готовий відповідати на питання про лот:\n<b>${escapeTgHtml(lot.title)}</b>\n\nНапиши питання — метод продажу, ставки учасників, документи тощо. Коли завершиш — тисни кнопку нижче чи просто /start.`,
      AI_END_BUTTON
    );
    return;
  }
  // Невідомий payload — поводимось як звичайний /start.
  await handleStart(chatId, true);
}

// Той самий пайплайн, що й /api/tender-chat та /api/sale-lot-chat (система-
// промпт із даними тендера/лота + документи + спільна історія повідомлень
// tender_chat_messages/sale_lot_chat_messages) — Telegram лише ще один
// "клієнт" тієї самої розмови, історія спільна із сайтом. Дубльовано, а не
// викликано HTTP-роут напряму: тут уже є supabase (service role) в цьому ж
// процесі, зайвий self-fetch додав би затримку й крихкість без користі.
async function handleAiQuestion(chatId: number, ctx: { kind: "tender" | "sale_lot"; targetId: string }, message: string) {
  // Коротке замикання ДО виклику AI й ДО списання денного ліміту — див.
  // lib/ai-topic-guard.ts.
  if (looksLikeAbuseAttempt(message)) {
    const table = ctx.kind === "tender" ? "tender_chat_messages" : "sale_lot_chat_messages";
    const idCol = ctx.kind === "tender" ? "tender_id" : "lot_id";
    await supabase.from(table).insert([
      { [idCol]: ctx.targetId, role: "user", content: message },
      { [idCol]: ctx.targetId, role: "assistant", content: ABUSE_REFUSAL_REPLY },
    ]);
    await tgSendMessage(chatId, ABUSE_REFUSAL_REPLY, AI_END_BUTTON);
    return;
  }

  const usage = await checkAndRecordTelegramAiUsage(supabase, chatId, "tender_chat");
  if (!usage.allowed) {
    await tgSendMessage(chatId, `⏳ Досягнуто безкоштовний ліміт ${FREE_DAILY_LIMIT} AI-питань на добу для цього чату. Спробуй завтра.`, AI_END_BUTTON);
    return;
  }

  await tgSendChatAction(chatId, "typing");

  try {
    if (ctx.kind === "tender") {
      const { data: tender, error } = await supabase
        .from("tenders")
        .select("title, category, cpv_code, estimated_value, currency, buyers(name, region)")
        .eq("id", ctx.targetId)
        .single();
      if (error || !tender) {
        await tgSendMessage(chatId, "⚠️ Тендер більше не знайдено.", MAIN_MENU);
        await clearAiContext(chatId);
        return;
      }
      const buyerInfo: any = (tender as any).buyers;
      const docText = await getTenderDocumentText(supabase, ctx.targetId);
      const { data: history } = await supabase
        .from("tender_chat_messages")
        .select("role, content")
        .eq("tender_id", ctx.targetId)
        .order("created_at", { ascending: true });
      const recentHistory = (history ?? []).slice(-20);

      const systemInstruction = `Ти відповідаєш на питання про конкретний державний тендер з Prozorro. Відповідай СТИСЛО, українською, по суті. Спирайся тільки на дані нижче — якщо відповіді в них немає, чесно скажи "у документах/даних тендеру цього не вказано", не вигадуй.

${TOPIC_GUARD_INSTRUCTION}

Дані тендеру:
- Назва: ${tender.title}
- Категорія: ${tender.category ?? "—"} (CPV ${tender.cpv_code ?? "—"})
- Замовник: ${buyerInfo?.name ?? "—"}, регіон: ${buyerInfo?.region ?? "—"}
- Очікувана вартість: ${tender.estimated_value ?? "—"} ${tender.currency ?? "UAH"}

${docText ? `Текст документів тендеру:\n${docText.combinedText}` : "(текст документів тендеру недоступний для аналізу — скановані файли без текстового шару або документи відсутні; відповідай лише на основі полів тендеру вище)"}`;

      const result = await callAiForTier(usage.tier, {
        system: systemInstruction,
        messages: [
          ...recentHistory.map((m: any) => ({ role: m.role === "assistant" ? ("assistant" as const) : ("user" as const), content: m.content })),
          { role: "user", content: message },
        ],
        maxTokens: 1000,
      });
      const reply = result.text || "Не вдалось згенерувати відповідь.";
      await updateAiUsageTokens(supabase, usage.usageRowId, result.inputTokens, result.outputTokens, result.provider);
      await supabase.from("tender_chat_messages").insert([
        { tender_id: ctx.targetId, role: "user", content: message },
        { tender_id: ctx.targetId, role: "assistant", content: reply },
      ]);
      await tgSendLongMessage(chatId, reply, AI_END_BUTTON);
    } else {
      const { data: lot, error } = await supabase
        .from("sale_lots")
        .select("title, description, selling_method, status, value_amount, currency, seller_name, region, locality, street_address, attempt_number, tender_period_end, auction_start")
        .eq("id", ctx.targetId)
        .single();
      if (error || !lot) {
        await tgSendMessage(chatId, "⚠️ Лот більше не знайдено.", MAIN_MENU);
        await clearAiContext(chatId);
        return;
      }
      const { data: bids } = await supabase
        .from("sale_lot_bids")
        .select("bidder_name, bid_amount, is_winner")
        .eq("lot_id", ctx.targetId)
        .order("bid_amount", { ascending: false });
      const docText = await getSaleLotDocumentText(supabase, ctx.targetId);
      const { data: history } = await supabase
        .from("sale_lot_chat_messages")
        .select("role, content")
        .eq("lot_id", ctx.targetId)
        .order("created_at", { ascending: true });
      const recentHistory = (history ?? []).slice(-20);

      const bidsText =
        bids && bids.length > 0
          ? bids.map((b: any) => `- ${b.bidder_name ?? "—"}: ${b.bid_amount ?? "—"} ${lot.currency ?? "UAH"}${b.is_winner ? " (переможець)" : ""}`).join("\n")
          : "(ставок ще немає або торги не відбулись)";

      const systemInstruction = `Ти відповідаєш на питання про конкретний лот аукціону з Prozorro.Продажі (продаж/оренда державного чи комунального майна, землі, майна банкрутів). Відповідай СТИСЛО, українською, по суті. Спирайся тільки на дані нижче — якщо відповіді в них немає, чесно скажи "у даних лота цього не вказано", не вигадуй.

${TOPIC_GUARD_INSTRUCTION}

Дані лота:
- Назва: ${lot.title}
- Опис: ${lot.description ?? "—"}
- Метод продажу: ${saleMethodLabel(lot.selling_method)}${lot.attempt_number ? ` (спроба №${lot.attempt_number})` : ""}
- Статус: ${lot.status ?? "—"}
- Стартова ціна: ${lot.value_amount ?? "—"} ${lot.currency ?? "UAH"}
- Продавець: ${lot.seller_name ?? "—"}
- Розташування: ${[lot.locality, lot.region].filter(Boolean).join(", ")} ${lot.street_address ?? ""}
- Прийом заявок до: ${lot.tender_period_end ?? "—"}
- Початок аукціону: ${lot.auction_start ?? "—"}

Учасники торгу:
${bidsText}

${docText ? `Текст документів лота:\n${docText.combinedText}` : "(текст документів лота недоступний — документи відсутні чи без текстового шару; відповідай лише на основі полів лота вище)"}`;

      const result = await callAiForTier(usage.tier, {
        system: systemInstruction,
        messages: [
          ...recentHistory.map((m: any) => ({ role: m.role === "assistant" ? ("assistant" as const) : ("user" as const), content: m.content })),
          { role: "user", content: message },
        ],
        maxTokens: 1000,
      });
      const reply = result.text || "Не вдалось згенерувати відповідь.";
      await updateAiUsageTokens(supabase, usage.usageRowId, result.inputTokens, result.outputTokens, result.provider);
      await supabase.from("sale_lot_chat_messages").insert([
        { lot_id: ctx.targetId, role: "user", content: message },
        { lot_id: ctx.targetId, role: "assistant", content: reply },
      ]);
      await tgSendLongMessage(chatId, reply, AI_END_BUTTON);
    }
  } catch (err) {
    console.error("Помилка AI-чату в Telegram:", err);
    await tgSendMessage(chatId, "⚠️ Помилка відповіді AI, спробуй ще раз.", AI_END_BUTTON);
  }
}

export async function POST(req: Request) {
  if (!WEBHOOK_SECRET) {
    return new Response("Service unavailable", { status: 503 });
  }
  const header = req.headers.get("x-telegram-bot-api-secret-token");
  if (header !== WEBHOOK_SECRET) {
    return new Response("Forbidden", { status: 403 });
  }

  const update = await req.json();

  try {
    if (update.message?.text) {
      const chatId = update.message.chat.id;
      const text = (update.message.text as string).trim();
      // "/start payload" — deep-link із кнопки "🤖 Запитати в Telegram" на
      // сайті; перевіряємо ДО точного "/start", інакше він ніколи не
      // спрацює (text === "/start" не збігається з "/start ask_123").
      if (text.startsWith("/start ")) {
        await clearAiContext(chatId);
        await handleStartPayload(chatId, text.slice("/start ".length).trim());
      } else if (text === "/start") {
        await clearAiContext(chatId);
        await handleStart(chatId, true);
      } else if (text === BTN_NEW) {
        await clearAiContext(chatId);
        await handleStart(chatId, false);
      } else if (text === "/stop" || text === BTN_STOP) {
        await clearAiContext(chatId);
        await handleStop(chatId);
      } else if (text === "/filters" || text === "/status" || text === BTN_FILTERS) {
        await handleFilters(chatId);
      } else {
        // Нерозпізнаний вільний текст — якщо чат зараз "у режимі AI-чату"
        // про конкретний тендер/лот (ROADMAP-14), це питання до AI, а не
        // незрозуміла команда.
        const ctx = await getAiContext(chatId);
        if (ctx) await handleAiQuestion(chatId, ctx, text);
        else await tgSendMessage(chatId, "Не розумію цю команду — скористайся кнопками нижче.", MAIN_MENU);
      }
    } else if (update.callback_query) {
      const cq = update.callback_query;
      const chatId = cq.message.chat.id;
      const messageId = cq.message.message_id;
      const data: string = cq.data ?? "";

      if (data === "aiend") {
        await clearAiContext(chatId);
        await tgEditMessageText(chatId, messageId, "✅ AI-чат завершено. Повертаю до звичайного меню.");
        await tgSendMessage(chatId, "Чим ще можу допомогти?", MAIN_MENU);
      } else if (data === "newfilter") {
        await tgSendMessage(chatId, "Обери категорію:", { inline_keyboard: categoryKeyboard(NEW) });
      } else if (data.startsWith("editstart:")) {
        await handleEditStart(chatId, messageId, data.slice("editstart:".length));
      } else if (data.startsWith("del:")) {
        await handleDelete(chatId, messageId, data.slice(4));
      } else if (data.startsWith("cat:")) {
        const [, id, catCode] = data.split(":");
        await handleCategoryPick(chatId, messageId, id, catCode);
      } else if (data.startsWith("reg:")) {
        const [, id, catCode, regionArg] = data.split(":");
        await handleRegionPick(chatId, messageId, id, catCode, regionArg);
      } else if (data.startsWith("minval:")) {
        const [, id, catCode, regionArg, amount] = data.split(":");
        await handleMinValuePick(chatId, messageId, id, catCode, regionArg, amount);
      }

      await tgAnswerCallbackQuery(cq.id);
    }
  } catch (err) {
    console.error("Помилка обробки Telegram-update:", err);
  }

  // Telegram повторює доставку при не-200 — завжди відповідаємо 200,
  // навіть якщо всередині сталась помилка (вже залогована вище), інакше
  // Telegram задублює update і зациклить ретраї.
  return new Response("OK", { status: 200 });
}
