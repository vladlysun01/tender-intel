/**
 * app/api/document-preview/route.ts
 *
 * Превʼю документа тендеру ПРЯМО в нашому iframe — без стороннього
 * Google Docs Viewer (docs.google.com/viewer), який виявився ненадійним:
 * часто не міг дотягти всі сторінки ("Страница 2 из 16, недоступно")
 * для документів з нетипових доменів на кшталт Prozorro. Тепер самі
 * конвертуємо .docx/.doc у HTML (mammoth/word-extractor — та сама
 * бібліотека, що й для AI-аналізу документів, lib/document-text.ts).
 *
 * .pdf теж проксіюємо через себе (а не напряму на Prozorro-URL в src
 * iframe) — інакше можливий X-Frame-Options/CSP з боку Prozorro тихо
 * блокує показ у чужому iframe. Через наш домен цієї проблеми нема.
 */

import { NextRequest, NextResponse } from "next/server";
import mammoth from "mammoth";
// @ts-ignore — немає офіційних типів
import WordExtractor from "word-extractor";
import { extOf, downloadDocument } from "@/lib/document-text";

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

function page(title: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<style>
  body { font-family: 'Inter', -apple-system, sans-serif; color: #1C1B1A; max-width: 760px; margin: 0 auto; padding: 32px 40px 80px; line-height: 1.6; }
  p { margin: 0 0 12px; }
  table { border-collapse: collapse; margin: 16px 0; }
  td, th { border: 1px solid #E4E3DF; padding: 6px 10px; }
  .fallback { color: #87877F; text-align: center; padding: 60px 20px; }
  .fallback a { color: #1F7A4D; }
</style>
</head>
<body>${bodyHtml}</body>
</html>`;
}

// SSRF-захист: url приходить від будь-якого анонімного відвідувача
// (публічний GET, без авторизації) — без цього переліку сервер можна
// було б змусити звернутись до БУДЬ-ЯКОЇ адреси (внутрішня мережа,
// метадані хмари, довільний зовнішній файл під виглядом нашого домену).
// Знайдено автономним аудитом безпеки 2026-09-18. Лише офіційні хости
// документів Prozorro/Prozorro.Sale — більше нізвідки документи тендерів
// чи лотів не приходять.
const ALLOWED_DOCUMENT_HOSTS = ["public-docs.prozorro.gov.ua", "procedure.prozorro.sale"];

function isAllowedDocumentUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" && ALLOWED_DOCUMENT_HOSTS.includes(parsed.hostname);
  } catch {
    return false;
  }
}

// A per-instance limit also works without storing client identifiers.
let minute = 0;
let requests = 0;

export async function GET(req: NextRequest) {
  const url = req.nextUrl.searchParams.get("url");
  const title = req.nextUrl.searchParams.get("title") ?? "Документ";
  if (!url) {
    return new NextResponse(page("Помилка", "<p>Відсутній параметр url.</p>"), {
      status: 400,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }
  if (!isAllowedDocumentUrl(url)) {
    return new NextResponse(page("Помилка", "<p>Недозволене джерело документа.</p>"), {
      status: 400,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  const currentMinute = Math.floor(Date.now() / 60_000);
  if (currentMinute !== minute) {
    minute = currentMinute;
    requests = 0;
  }
  if (++requests > 60) {
    return new NextResponse("Too many document requests", {
      status: 429,
      headers: { "Retry-After": "60" },
    });
  }

  const ext = extOf(title) || extOf(url);

  try {
    const buffer = await downloadDocument(url);
    if (!buffer) {
      throw new Error("Не вдалось завантажити файл");
    }

    if (ext === ".pdf") {
      return new NextResponse(new Uint8Array(buffer), { headers: { "Content-Type": "application/pdf" } });
    }

    if (ext === ".docx") {
      const { value: html } = await mammoth.convertToHtml({ buffer });
      return new NextResponse(page(title, html), { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }

    if (ext === ".doc") {
      const extractor = new WordExtractor();
      const doc = await extractor.extract(buffer);
      const paragraphs = doc
        .getBody()
        .split("\n")
        .map((line: string) => `<p>${escapeHtml(line) || "&nbsp;"}</p>`)
        .join("");
      return new NextResponse(page(title, paragraphs), { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }

    return new NextResponse(
      page(
        title,
        `<div class="fallback">Перегляд цього формату не підтримується.<br/><a href="${url}" target="_blank" rel="noopener noreferrer">Завантажити файл напряму ↗</a></div>`
      ),
      { headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  } catch (err: any) {
    console.error("document-preview помилка:", err);
    return new NextResponse(
      page(
        title,
        `<div class="fallback">Не вдалось відобразити превʼю (можливо, скановане зображення без тексту).<br/><a href="${url}" target="_blank" rel="noopener noreferrer">Завантажити файл напряму ↗</a></div>`
      ),
      { headers: { "Content-Type": "text/html; charset=utf-8" } }
    );
  }
}
