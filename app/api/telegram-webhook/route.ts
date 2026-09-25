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
 */

import { createClient } from "@supabase/supabase-js";
import { CPV_DIVISIONS } from "@/lib/cpvDivisions";
import { REGIONS } from "@/lib/regions";
import { tgSendMessage, tgEditMessageText, tgAnswerCallbackQuery, escapeTgHtml, type InlineKeyboard, type TgReplyMarkup } from "@/lib/telegramBot";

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

      if (data === "newfilter") {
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
