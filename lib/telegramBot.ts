/**
 * lib/telegramBot.ts
 *
 * Інтерактивний Telegram-бот сповіщень за критеріями (2026-09-25, лівер
 * 9 нічної сесії) — той самий бот (@tender_intel_newsBot, TELEGRAM_BOT_TOKEN),
 * що вже постить новини в канал (lib/telegram.ts, окремий файл — інша
 * турбота: там канал і HTML-форматування статті, тут приватні чати й
 * inline-клавіатури). Використовується і вебхуком
 * (app/api/telegram-webhook), і check-alerts.ts (сам крон надсилає
 * сповіщення).
 */

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;

function apiUrl(method: string) {
  return `https://api.telegram.org/bot${BOT_TOKEN}/${method}`;
}

export type InlineKeyboard = { text: string; callback_data: string }[][];

// reply_markup для sendMessage може бути або inline-клавіатурою (кнопки
// прив'язані до КОНКРЕТНОГО повідомлення, шлють callback_query), або
// персистентною клавіатурою (замінює звичайну клавіатуру телефону,
// кнопки шлють свій текст як звичайне повідомлення) — різні UI-елементи
// Telegram, обидва потрібні: inline для вибору категорії/регіону
// (стан "закодований" у самій кнопці), persistent для головного меню
// (запит користувача 2026-09-25: "шоб не доводилось писати вручну").
export type TgReplyMarkup =
  | { inline_keyboard: InlineKeyboard }
  | { keyboard: string[][]; resize_keyboard?: boolean }
  | { remove_keyboard: true };

export async function tgSendMessage(chatId: number, text: string, replyMarkup?: TgReplyMarkup) {
  if (!BOT_TOKEN) return;
  const res = await fetch(apiUrl("sendMessage"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: "HTML",
      reply_markup: replyMarkup,
    }),
  });
  if (!res.ok) console.error("Telegram sendMessage помилка:", await res.text());
}

export async function tgEditMessageText(chatId: number, messageId: number, text: string, replyMarkup?: InlineKeyboard) {
  if (!BOT_TOKEN) return;
  const res = await fetch(apiUrl("editMessageText"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      message_id: messageId,
      text,
      parse_mode: "HTML",
      reply_markup: replyMarkup ? { inline_keyboard: replyMarkup } : undefined,
    }),
  });
  if (!res.ok) console.error("Telegram editMessageText помилка:", await res.text());
}

export async function tgAnswerCallbackQuery(callbackQueryId: string, text?: string) {
  if (!BOT_TOKEN) return;
  await fetch(apiUrl("answerCallbackQuery"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ callback_query_id: callbackQueryId, text }),
  });
}

export function escapeTgHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
