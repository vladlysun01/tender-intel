/**
 * lib/telegram.ts
 *
 * Автопост опублікованих новин у Telegram-канал TenderIntel — запит
 * користувача 2026-09-21: одна дія (кнопка "Опублікувати" в
 * /admin/articles) розсилає одразу і на сайт, і в TG (заголовок+анонс+
 * посилання на /news/[slug]).
 *
 * TELEGRAM_BOT_TOKEN/TELEGRAM_CHANNEL_ID — якщо не задані, пост просто
 * пропускається (isTelegramConfigured), без падіння самого апруву:
 * публікація на сайті не має залежати від того, чи налаштований TG.
 */

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHANNEL_ID = process.env.TELEGRAM_CHANNEL_ID; // напр. "@tenderintel_news" або "-100123456789"

export function isTelegramConfigured(): boolean {
  return !!BOT_TOKEN && !!CHANNEL_ID;
}

export async function postArticleToTelegram(params: { title: string; excerpt: string | null; url: string }): Promise<void> {
  if (!isTelegramConfigured()) return;

  const text = [`📰 <b>${escapeHtml(params.title)}</b>`, params.excerpt ? escapeHtml(params.excerpt) : null, `\n${params.url}`]
    .filter(Boolean)
    .join("\n\n");

  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: CHANNEL_ID,
      text,
      parse_mode: "HTML",
      disable_web_page_preview: false,
    }),
  });

  if (!res.ok) {
    // Не кидаємо помилку далі — публікація на сайті вже відбулась,
    // збій Telegram-посту не має відкочувати чи ламати сам апрув.
    console.error("Telegram-пост не вдався:", await res.text());
  }
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
