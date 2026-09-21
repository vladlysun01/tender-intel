/**
 * lib/telegram.ts
 *
 * Автопост опублікованих новин у Telegram-канал TenderIntel — запит
 * користувача 2026-09-21: одна дія (кнопка "Опублікувати" в
 * /admin/articles) розсилає одразу і на сайт, і в TG.
 *
 * Формат уточнювався тричі наживо (тестові пости в канал) — фінальна
 * версія: ПОВНИЙ текст статті (не анонс), замасковане посилання-джерело
 * внизу (<a href>, не гола URL), прев'ю вимкнене (нема og:image на
 * сторінках статей — "маленька мініатюра" через prefer_small_media просто
 * не спрацьовує, тож вимикаємо картку зовсім, лишається чистий текст).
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

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// Той самий легкий markdown, що app/ArticleBody.tsx (## заголовки,
// **жирний**, - списки) — тут перетворюємо в Telegram HTML замість JSX.
function inlineBoldToHtml(text: string): string {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .map((p) => (p.startsWith("**") && p.endsWith("**") ? `<b>${escapeHtml(p.slice(2, -2))}</b>` : escapeHtml(p)))
    .join("");
}

function articleContentToTelegramHtml(content: string): string {
  const blocks = content.split(/\n\s*\n/);
  return blocks
    .map((block) => {
      const trimmed = block.trim();
      if (!trimmed) return null;
      if (trimmed.startsWith("## ")) return `<b>${escapeHtml(trimmed.slice(3))}</b>`;
      const lines = trimmed.split("\n").map((l) => l.trim());
      if (lines.every((l) => l.startsWith("- "))) {
        return lines.map((l) => `• ${inlineBoldToHtml(l.slice(2))}`).join("\n");
      }
      return inlineBoldToHtml(trimmed);
    })
    .filter(Boolean)
    .join("\n\n");
}

export async function postArticleToTelegram(params: { title: string; content: string; url: string }): Promise<void> {
  if (!isTelegramConfigured()) return;

  const text = [
    `📰 <b>${escapeHtml(params.title)}</b>`,
    articleContentToTelegramHtml(params.content),
    `<a href="${params.url}">📎 Джерело: Tender Intel</a>`,
  ].join("\n\n");

  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: CHANNEL_ID,
      text: text.slice(0, 4096), // ліміт Telegram на довжину повідомлення
      parse_mode: "HTML",
      link_preview_options: { is_disabled: true },
    }),
  });

  if (!res.ok) {
    // Не кидаємо помилку далі — публікація на сайті вже відбулась,
    // збій Telegram-посту не має відкочувати чи ламати сам апрув.
    console.error("Telegram-пост не вдався:", await res.text());
  }
}
