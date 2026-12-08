/**
 * lib/document-text.ts
 *
 * Спільна логіка витягування тексту з документів тендеру (.doc/.docx/.pdf).
 * Раніше жила тільки всередині app/api/analyze-documents/route.ts — винесена
 * сюди, бо тепер її використовує і /api/tender-chat, і /api/document-preview.
 * Результат кешується в tender_document_text_cache: качати й перепарсювати
 * документи на КОЖЕН запит (кожне повідомлення чату, кожен force-реаналіз) —
 * дорого й повільно.
 *
 * .doc (старий бінарний формат, ще з Word 97-2003) — через word-extractor,
 * mammoth уміє лише .docx (сучасний ZIP/XML-формат).
 *
 * Скановані PDF (без текстового шару) — коли pdfjs витягує майже порожній
 * текст, віддаємо той самий файл напряму в Gemini як мультимодальний ввід
 * (він "бачить" сторінки, а не тільки читає текстовий шар) і просимо
 * розшифрувати. Свідомо НЕ через Tesseract чи Google Vision — Gemini вже
 * безкоштовно використовується для чернеток/аналізу/чату, тож жодних нових
 * залежностей чи витрат.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import mammoth from "mammoth";
// @ts-ignore — немає офіційних типів
import WordExtractor from "word-extractor";
import { fetchTenderDetails } from "@/lib/prozorro";
import { fetchSaleLotDetails } from "@/lib/sale-prozorro";

const NON_PREVIEWABLE_EXT = [".p7s", ".zip", ".rar", ".7z", ".sig", ".dat"];
const MAX_TOTAL_CHARS = 60000; // обмежуємо обсяг тексту, що йде в промпт
const MIN_TEXT_LAYER_CHARS = 30; // менше цього з текстового шару PDF — вважаємо скан, пробуємо OCR

export function extOf(url: string): string {
  const clean = url.split("?")[0].toLowerCase();
  const idx = clean.lastIndexOf(".");
  return idx === -1 ? "" : clean.slice(idx);
}

// БАГ, знайдений через реальні логи Vercel (не відтворювався локально —
// на macOS опційна нативна залежність @napi-rs/canvas-darwin-arm64
// встановлюється й усе працює): "legacy"-збірка pdfjs-dist під час
// власної ініціалізації перевіряє наявність DOMMatrix/Path2D/ImageData
// в global scope, щоб підключити @napi-rs/canvas як полізаповнення для
// рендерингу в Node.js. На Vercel ця опційна нативна залежність не
// встановлюється (типова проблема @napi-rs/* пакетів у serverless) —
// pdfjs-dist сам це виявляє (пише Warning: Cannot find module
// '@napi-rs/canvas'), але тоді падає з ReferenceError: DOMMatrix is not
// defined ще на етапі імпорту, ще ДО виклику будь-якої нашої функції.
//
// Нам рендеринг сторінок у зображення не потрібен ВЗАГАЛІ — тільки
// getTextContent() для витягу тексту, тому досить порожніх заглушок
// замість реального canvas.
//
// ВАЖЛИВО: статичний `import ... from "pdfjs-dist/..."` хостився б на
// початок файлу і виконався б РАНІШЕ за будь-який наш код (в т.ч. цю
// заглушку) — тому імпорт зроблено динамічним (await import), яка
// виконується саме в точці виклику, після встановлення заглушок нижче.
function ensurePdfjsNodePolyfills() {
  const g = globalThis as any;
  if (typeof g.DOMMatrix === "undefined") g.DOMMatrix = class DOMMatrix {};
  if (typeof g.Path2D === "undefined") g.Path2D = class Path2D {};
  if (typeof g.ImageData === "undefined") g.ImageData = class ImageData {};
}

async function extractPdfText(buffer: Buffer): Promise<string> {
  ensurePdfjsNodePolyfills();
  // @ts-ignore — legacy-збірка pdfjs-dist призначена саме для Node.js без DOM
  const pdfjsLib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
  let text = "";
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map((item: any) => item.str ?? "").join(" ") + "\n";
  }
  return text;
}

async function extractDocText(buffer: Buffer): Promise<string> {
  const extractor = new WordExtractor();
  const doc = await extractor.extract(buffer);
  return doc.getBody();
}

async function ocrPdfViaGemini(buffer: Buffer): Promise<string | null> {
  if (!process.env.GEMINI_API_KEY) return null;
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${process.env.GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { inlineData: { mimeType: "application/pdf", data: buffer.toString("base64") } },
                {
                  text: "Це скановане зображення документа без текстового шару. Розшифруй (OCR) увесь текст, який бачиш на сторінках, дослівно, без власних коментарів чи пояснень — лише сам текст документа.",
                },
              ],
            },
          ],
          generationConfig: { maxOutputTokens: 8000 },
        }),
      }
    );
    if (!res.ok) {
      console.error("Gemini OCR помилка:", await res.text());
      return null;
    }
    const data = await res.json();
    return data.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
  } catch (err) {
    console.error("Gemini OCR виняток:", err);
    return null;
  }
}

// SSRF-захист (див. коментар у app/api/document-preview/route.ts, де це
// й знайшли): усі документи тендерів/лотів приходять лише з офіційних
// хостів Prozorro/Prozorro.Sale. Тут — той самий allowlist, як
// останній рубіж захисту для будь-якого майбутнього виклику
// downloadDocument, не лише сьогоднішнього document-preview.
const ALLOWED_DOCUMENT_HOSTS = ["public-docs.prozorro.gov.ua", "procedure.prozorro.sale"];

export async function downloadDocument(url: string): Promise<Buffer | null> {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || !ALLOWED_DOCUMENT_HOSTS.includes(parsed.hostname)) {
      console.warn("downloadDocument: недозволений хост, відхилено:", url);
      return null;
    }
  } catch {
    return null;
  }
  const maxBytes = 15 * 1024 * 1024;
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15_000) });
  if (!res.ok || !res.body) return null;
  const reader = res.body.getReader();
  if (Number(res.headers.get("content-length")) > maxBytes) {
    await reader.cancel();
    return null;
  }

  const chunks: Buffer[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
}

async function extractOne(url: string, title: string): Promise<string | null> {
  try {
    const buffer = await downloadDocument(url);
    if (!buffer) return null;
    const ext = extOf(title) || extOf(url);

    if (ext === ".docx") return (await mammoth.extractRawText({ buffer })).value;
    if (ext === ".doc") return await extractDocText(buffer);
    if (ext === ".pdf") {
      const textLayer = await extractPdfText(buffer);
      if (textLayer.trim().length >= MIN_TEXT_LAYER_CHARS) return textLayer;
      // Текстового шару майже нема — імовірно скан, пробуємо OCR через Gemini
      return (await ocrPdfViaGemini(buffer)) ?? textLayer;
    }
    return null;
  } catch (err) {
    console.error(`Не вдалось витягти текст з "${title}":`, err);
    return null;
  }
}

export interface TenderDocumentText {
  combinedText: string;
  documentsExtracted: number;
  fromCache: boolean;
}

/**
 * Повертає закешований текст документів тендеру, або витягує його заново
 * (Prozorro -> завантаження .docx/.pdf -> текст) і кешує на майбутнє.
 * force=true ігнорує кеш (використовує "Оновити аналіз" в analyze-documents).
 */
export async function getTenderDocumentText(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: SupabaseClient<any, any, any>,
  tenderId: string,
  force = false
): Promise<TenderDocumentText | null> {
  if (!force) {
    const { data: cached } = await supabaseAdmin
      .from("tender_document_text_cache")
      .select("combined_text, documents_extracted")
      .eq("tender_id", tenderId)
      .maybeSingle();
    if (cached) {
      return {
        combinedText: (cached as any).combined_text,
        documentsExtracted: (cached as any).documents_extracted,
        fromCache: true,
      };
    }
  }

  const raw = await fetchTenderDetails(tenderId);
  if (!raw) return null;

  const allDocs = (raw.documents ?? []) as any[];
  // ВАЖЛИВО: розширення визначаємо спершу з НАЗВИ файлу, а не з URL —
  // Prozorro зазвичай віддає посилання виду .../get/<id> БЕЗ розширення
  // в самому URL, воно є лише в title. URL — лише запасний варіант.
  const candidates = allDocs.filter((d) => {
    const ext = extOf(d.title ?? "") || extOf(d.url ?? "");
    return !NON_PREVIEWABLE_EXT.includes(ext) && (ext === ".docx" || ext === ".doc" || ext === ".pdf");
  });

  let combinedText = "";
  let documentsExtracted = 0;
  for (const doc of candidates) {
    if (combinedText.length >= MAX_TOTAL_CHARS) break;
    const text = await extractOne(doc.url, doc.title ?? doc.documentType);
    if (text) {
      combinedText += `\n\n=== Документ: ${doc.title ?? doc.documentType} ===\n${text}`.slice(
        0,
        MAX_TOTAL_CHARS - combinedText.length
      );
      documentsExtracted++;
    }
  }

  if (documentsExtracted === 0) return null;

  await supabaseAdmin.from("tender_document_text_cache").upsert({
    tender_id: tenderId,
    combined_text: combinedText,
    documents_extracted: documentsExtracted,
    extracted_at: new Date().toISOString(),
  });

  return { combinedText, documentsExtracted, fromCache: false };
}

/**
 * Той самий принцип, що getTenderDocumentText, але для лотів
 * Prozorro.Продажі: кеш окремий (sale_lot_document_text_cache), джерело
 * сирих даних — fetchSaleLotDetails (procedure.prozorro.sale), не
 * public-api.prozorro.gov.ua. Сама логіка витягу тексту (extractOne,
 * підтримувані формати) — спільна, ніякого дублювання.
 */
export async function getSaleLotDocumentText(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabaseAdmin: SupabaseClient<any, any, any>,
  lotId: string,
  force = false
): Promise<TenderDocumentText | null> {
  if (!force) {
    const { data: cached } = await supabaseAdmin
      .from("sale_lot_document_text_cache")
      .select("combined_text, documents_extracted")
      .eq("lot_id", lotId)
      .maybeSingle();
    if (cached) {
      return {
        combinedText: (cached as any).combined_text,
        documentsExtracted: (cached as any).documents_extracted,
        fromCache: true,
      };
    }
  }

  const raw = await fetchSaleLotDetails(lotId);
  if (!raw) return null;

  const allDocs = (raw.documents ?? []) as any[];
  const candidates = allDocs.filter((d) => {
    const ext = extOf(d.title?.uk_UA ?? d.title?.en_US ?? "") || extOf(d.url ?? "");
    return !NON_PREVIEWABLE_EXT.includes(ext) && (ext === ".docx" || ext === ".doc" || ext === ".pdf");
  });

  let combinedText = "";
  let documentsExtracted = 0;
  for (const doc of candidates) {
    if (combinedText.length >= MAX_TOTAL_CHARS) break;
    const title = doc.title?.uk_UA ?? doc.title?.en_US ?? doc.documentType ?? "документ";
    const text = await extractOne(doc.url, title);
    if (text) {
      combinedText += `\n\n=== Документ: ${title} ===\n${text}`.slice(0, MAX_TOTAL_CHARS - combinedText.length);
      documentsExtracted++;
    }
  }

  if (documentsExtracted === 0) return null;

  await supabaseAdmin.from("sale_lot_document_text_cache").upsert({
    lot_id: lotId,
    combined_text: combinedText,
    documents_extracted: documentsExtracted,
    extracted_at: new Date().toISOString(),
  });

  return { combinedText, documentsExtracted, fromCache: false };
}
