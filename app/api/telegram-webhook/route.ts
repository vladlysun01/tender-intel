/**
 * app/api/telegram-webhook/route.ts
 *
 * Приймає update'и від @tender_intel_newsBot (2026-09-25, лівер 9) —
 * повністю самодостатній флоу ВСЕРЕДИНІ Telegram, без прив'язки до
 * акаунту сайту: /start → inline-клавіатура категорій (CPV_DIVISIONS,
 * той самий довідник, що на /category) → клавіатура регіонів (REGIONS)
 * → рядок у email_subscriptions (email=null, telegram_chat_id=chat.id).
 * Без збереження проміжного стану "на чому зупинився" — крок 2
 * (регіон) кодує вибір кроку 1 (категорія) прямо у своєму callback_data,
 * тому нема потреби в окремій таблиці "чернетка підписки".
 *
 * Дедуплікація/розсилка сама — вже робочий cron check-alerts.ts,
 * розширений цієї ж ночі надсилати і в Telegram, коли є telegram_chat_id.
 *
 * Персистентне меню (запит користувача, той самий день) — три кнопки
 * під полем вводу (➕ Новий фільтр / 📋 Мої фільтри / 🔕 Відписатись),
 * тап шле текст кнопки як звичайне повідомлення, оброблюється нарівні
 * з /start, /filters, /stop. Плюс setMyCommands (зареєстровано напряму
 * через Telegram API, не з коду) — дає "/" автодоповнення і кнопку ☰.
 */

import { createClient } from "@supabase/supabase-js";
import { CPV_DIVISIONS } from "@/lib/cpvDivisions";
import { REGIONS } from "@/lib/regions";
import { tgSendMessage, tgEditMessageText, tgAnswerCallbackQuery, escapeTgHtml, type InlineKeyboard, type TgReplyMarkup } from "@/lib/telegramBot";

const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

const WEBHOOK_SECRET = process.env.TELEGRAM_WEBHOOK_SECRET;

// Персистентна клавіатура (запит користувача 2026-09-25: "щоб не
// доводилось писати вручну старт... кнопки по всім функціям") — лежить
// під полем вводу постійно, тап шле відповідний текст як звичайне
// повідомлення (оброблюється нижче так само, як /start, /filters, /stop).
// Окремо від setMyCommands (реєструється один раз напряму через API,
// не з коду) — та команда дає ще й "/" автодоповнення і кнопку ☰.
const BTN_NEW = "➕ Новий фільтр";
const BTN_FILTERS = "📋 Мої фільтри";
const BTN_STOP = "🔕 Відписатись";

const MAIN_MENU: TgReplyMarkup = { keyboard: [[BTN_NEW], [BTN_FILTERS, BTN_STOP]], resize_keyboard: true };

function categoryKeyboard(): InlineKeyboard {
  return [
    [{ text: "🔔 Усі категорії", callback_data: "cat:all" }],
    ...CPV_DIVISIONS.map((d) => [{ text: d.label, callback_data: `cat:${d.code}` }]),
  ];
}

function regionKeyboard(catCode: string): InlineKeyboard {
  return [
    [{ text: "🌍 Вся Україна", callback_data: `reg:${catCode}:all` }],
    ...REGIONS.map((r, idx) => [{ text: r, callback_data: `reg:${catCode}:${idx}` }]),
  ];
}

function catLabel(code: string): string {
  if (code === "all") return "усі категорії";
  return CPV_DIVISIONS.find((d) => d.code === code)?.label ?? code;
}

async function handleStart(chatId: number, greet: boolean) {
  // Персистентне меню шлеться ОКРЕМИМ повідомленням — reply_markup у
  // Telegram приймає або inline-клавіатуру, або persistent-клавіатуру,
  // не обидві одразу на одному повідомленні. Перше — тільки при
  // справжньому /start чи першому дотику (не при "➕ Новий фільтр" від
  // уже підписаного, щоб не дублювати привітання щоразу).
  if (greet) {
    await tgSendMessage(
      chatId,
      "👋 Привіт! Я бот <b>Tender Intel</b> — надсилаю нові тендери Prozorro за твоїми критеріями миттєво, щойно вони з'являються.",
      MAIN_MENU
    );
  }
  await tgSendMessage(chatId, "Обери категорію:", { inline_keyboard: categoryKeyboard() });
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
    count > 0
      ? `🔕 Відписано від ${count} ${count === 1 ? "фільтра" : "фільтрів"}.`
      : "У тебе й так немає активних підписок.",
    MAIN_MENU
  );
}

async function handleFilters(chatId: number) {
  const { data } = await supabase
    .from("email_subscriptions")
    .select("cpv_prefix, region")
    .eq("telegram_chat_id", chatId)
    .eq("is_active", true);

  if (!data || data.length === 0) {
    await tgSendMessage(chatId, "Немає активних фільтрів.", MAIN_MENU);
    return;
  }

  const lines = data.map((s) => `• ${s.cpv_prefix ? catLabel(s.cpv_prefix) : "усі категорії"} · ${s.region ?? "вся Україна"}`);
  await tgSendMessage(chatId, `<b>Твої активні фільтри (${data.length}):</b>\n${lines.join("\n")}`, MAIN_MENU);
}

async function handleCategoryPick(chatId: number, messageId: number, catCode: string) {
  await tgEditMessageText(chatId, messageId, `Категорія: <b>${escapeTgHtml(catLabel(catCode))}</b>\n\nТепер обери регіон:`, regionKeyboard(catCode));
}

async function handleRegionPick(chatId: number, messageId: number, catCode: string, regionArg: string) {
  const cpv_prefix = catCode === "all" ? null : catCode;
  const regionIdx = regionArg === "all" ? null : Number(regionArg);
  const region = regionIdx != null ? REGIONS[regionIdx] ?? null : null;

  const { error } = await supabase.from("email_subscriptions").insert({
    telegram_chat_id: chatId,
    cpv_prefix,
    region,
    frequency: "instant",
    is_active: true,
  });

  if (error) {
    console.error("Не вдалось зберегти telegram-підписку:", error);
    await tgEditMessageText(chatId, messageId, "⚠️ Не вдалось зберегти фільтр, спробуй ще раз через /start.");
    return;
  }

  await tgEditMessageText(
    chatId,
    messageId,
    `✅ Готово! Надсилатиму нові тендери:\n<b>${escapeTgHtml(catLabel(catCode))}</b> · ${escapeTgHtml(region ?? "вся Україна")}\n\n/filters — переглянути всі фільтри\n/stop — відписатись\n/start — додати ще один фільтр`,
    [[{ text: "➕ Додати ще один фільтр", callback_data: "restart" }]]
  );
}

export async function POST(req: Request) {
  if (WEBHOOK_SECRET) {
    const header = req.headers.get("x-telegram-bot-api-secret-token");
    if (header !== WEBHOOK_SECRET) {
      return new Response("Forbidden", { status: 403 });
    }
  }

  const update = await req.json();

  try {
    if (update.message?.text) {
      const chatId = update.message.chat.id;
      const text = (update.message.text as string).trim();
      if (text === "/start") await handleStart(chatId, true);
      else if (text === BTN_NEW) await handleStart(chatId, false);
      else if (text === "/stop" || text === BTN_STOP) await handleStop(chatId);
      else if (text === "/filters" || text === "/status" || text === BTN_FILTERS) await handleFilters(chatId);
      else await tgSendMessage(chatId, "Не розумію цю команду — скористайся кнопками нижче.", MAIN_MENU);
    } else if (update.callback_query) {
      const cq = update.callback_query;
      const chatId = cq.message.chat.id;
      const messageId = cq.message.message_id;
      const data: string = cq.data ?? "";

      if (data === "restart") {
        await handleStart(chatId, false); // персистентне меню вже показане раніше, не дублюємо
      } else if (data.startsWith("cat:")) {
        const catCode = data.slice(4);
        await handleCategoryPick(chatId, messageId, catCode);
      } else if (data.startsWith("reg:")) {
        const [, catCode, regionArg] = data.split(":");
        await handleRegionPick(chatId, messageId, catCode, regionArg);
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
