/**
 * sync-edr.ts
 *
 * Зіставляє наші компанії (companies.edrpou) з відкритим датасетом ЄДР
 * (data.gov.ua, "Юридичні особи" — UO.xml, ~2 млн записів, оновлюється
 * там щотижня) — витягує керівника, засновників, бенефіціарів, статус,
 * банкрутство/припинення. Дослідження цього джерела — розмова з
 * користувачем 2026-09-20; жодної реєстрації чи API-ключа не потрібно,
 * CC-BY 4.0, пряме завантаження.
 *
 * Файл 3+ ГБ розпакований — НЕ тягнемо в пам'ять весь. Читаємо
 * рядок-за-рядком (кожен <SUBJECT> — один рядок), фільтруємо по
 * ЄДРПОУ, які вже є в companies (~35 тис. — імпортувати всі ~2 млн
 * записів ЄДР сенсу немає, нас цікавлять лише учасники тендерів,
 * яких ми вже бачили). Кодування джерела — windows-1251, не UTF-8.
 *
 * Розрахований на щотижневий запуск (.github/workflows/edr-sync.yml,
 * той самий підхід, що check-alerts.ts) — файл на data.gov.ua сам
 * оновлюється раз на тиждень, частіше синкати немає сенсу.
 *
 * EDR_LOCAL_ZIP=/шлях/до/uo.zip — для локальної розробки, щоб не тягнути
 * 300 МБ щоразу під час тестування скрипта.
 *
 * Запуск: npm run sync-edr
 */

import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";
import { createReadStream, createWriteStream, existsSync, mkdtempSync, rmSync } from "fs";
import { createInterface } from "readline";
import { tmpdir } from "os";
import path from "path";
import { pipeline } from "stream/promises";
import { Extract as UnzipExtract } from "unzipper";

const EDR_ZIP_URL =
  "https://data.gov.ua/dataset/03cc1239-3988-4451-aa0d-aadb77448714/resource/d40cc921-39bb-44fd-be06-dc02589f45c6/download/uo.zip";

const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  realtime: { transport: ws as any },
});

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .trim();
}

function extractTag(line: string, tag: string): string | null {
  if (new RegExp(`<${tag}\\s*/>`).test(line)) return null;
  const m = line.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`));
  if (!m || !m[1]) return null;
  const text = decodeXmlEntities(m[1]);
  return text.length > 0 ? text : null;
}

function extractAllInner(line: string, outerTag: string, innerTag: string): string[] {
  const outer = line.match(new RegExp(`<${outerTag}>([\\s\\S]*?)<\\/${outerTag}>`));
  if (!outer) return [];
  const matches = [...outer[1].matchAll(new RegExp(`<${innerTag}>([\\s\\S]*?)<\\/${innerTag}>`, "g"))];
  return matches.map((m) => decodeXmlEntities(m[1])).filter(Boolean);
}

type EdrRecord = {
  edrpou: string;
  name: string | null;
  stan: string | null;
  director_name: string[] | null;
  founders: string[] | null;
  beneficiaries: string[] | null;
  is_terminated: boolean;
  termination_info: string | null;
  bankruptcy_info: string | null;
  registration_info: string | null;
};

function parseSubjectLine(line: string): EdrRecord | null {
  const edrpouMatch = line.match(/<EDRPOU>(\d+)<\/EDRPOU>/);
  if (!edrpouMatch) return null;

  const signers = extractAllInner(line, "SIGNERS", "SIGNER");
  const founders = extractAllInner(line, "FOUNDERS", "FOUNDER");
  const beneficiaries = extractAllInner(line, "BENEFICIARIES", "BENEFICIARY");
  const terminationInfo = extractTag(line, "TERMINATED_INFO");

  // Масив, НЕ .join("; ") в один рядок — кожен FOUNDER/BENEFICIARY/SIGNER
  // сам усередині вже має "; "-роздільники (ім'я; громадянство: X; частка
  // - Y), тому склеювання кількох записів тим самим роздільником робило
  // межі між ними нерозрізнюваними (знайдено користувачем 2026-09-20).
  return {
    edrpou: edrpouMatch[1],
    name: extractTag(line, "NAME"),
    stan: extractTag(line, "STAN"),
    director_name: signers.length > 0 ? signers : null,
    founders: founders.length > 0 ? founders : null,
    beneficiaries: beneficiaries.length > 0 ? beneficiaries : null,
    is_terminated: terminationInfo !== null,
    termination_info: terminationInfo,
    bankruptcy_info: extractTag(line, "BANKRUPTCY_READJUSTMENT_INFO"),
    registration_info: extractTag(line, "REGISTRATION"),
  };
}

async function downloadZip(destPath: string): Promise<void> {
  console.log("Завантажую uo.zip з data.gov.ua...");
  const res = await fetch(EDR_ZIP_URL);
  if (!res.ok || !res.body) throw new Error(`Не вдалось завантажити uo.zip: HTTP ${res.status}`);
  await pipeline(res.body as any, createWriteStream(destPath));
  console.log("Завантажено:", destPath);
}

async function unzipXml(zipPath: string, destDir: string): Promise<string> {
  console.log("Розпаковую...");
  await pipeline(createReadStream(zipPath), UnzipExtract({ path: destDir }));
  const xmlPath = path.join(destDir, "UO.xml");
  if (!existsSync(xmlPath)) throw new Error(`Не знайдено UO.xml після розпакування в ${destDir}`);
  return xmlPath;
}

async function main() {
  const workDir = mkdtempSync(path.join(tmpdir(), "edr-sync-"));
  const zipPath = process.env.EDR_LOCAL_ZIP || path.join(workDir, "uo.zip");

  try {
    if (!process.env.EDR_LOCAL_ZIP) {
      await downloadZip(zipPath);
    } else {
      console.log("Використовую локальний файл:", zipPath);
    }

    const xmlPath = await unzipXml(zipPath, workDir);

    console.log("Завантажую відомі ЄДРПОУ з нашої бази...");
    const knownEdrpous = new Set<string>();
    {
      const PAGE = 1000;
      let from = 0;
      for (;;) {
        const { data, error } = await supabase.from("companies").select("edrpou").range(from, from + PAGE - 1);
        if (error) throw error;
        if (!data || data.length === 0) break;
        for (const row of data) if (row.edrpou) knownEdrpous.add(row.edrpou);
        if (data.length < PAGE) break;
        from += PAGE;
      }
    }
    console.log(`Відомих ЄДРПОУ: ${knownEdrpous.size}`);

    console.log("Читаю UO.xml (потоково, рядок за рядком)...");
    const rl = createInterface({
      input: createReadStream(xmlPath, { encoding: "binary" }),
      crlfDelay: Infinity,
    });

    const decoder = new TextDecoder("windows-1251");
    let processed = 0;
    let matched = 0;
    // Map, не масив: той самий ЄДРПОУ трапляється в ЄДР кілька разів
    // (історичні записи — перереєстрація тощо) — знайдено емпірично,
    // Postgres падав з "ON CONFLICT DO UPDATE command cannot affect row
    // a second time", коли дублікат опинявся в одній пачці upsert. Map
    // природно лишає останній (найсвіжіший у файлі) запис на ЄДРПОУ.
    let batch = new Map<string, EdrRecord>();
    const BATCH_SIZE = 500;

    async function flushBatch() {
      if (batch.size === 0) return;
      const rows = [...batch.values()].map((r) => ({ ...r, synced_at: new Date().toISOString() }));
      const { error } = await supabase.from("edr_extract").upsert(rows, { onConflict: "edrpou" });
      if (error) console.error("Помилка запису пачки в edr_extract:", error.message);
      batch = new Map();
    }

    for await (const rawLine of rl) {
      processed++;
      if (!rawLine.includes("<SUBJECT>")) continue;
      // readline у binary-режимі повертає рядок як latin1-байти — конвертуємо
      // в справжній UTF-8 текст через windows-1251 (кодування джерела).
      const line = decoder.decode(Buffer.from(rawLine, "binary"));
      const edrpouMatch = line.match(/<EDRPOU>(\d+)<\/EDRPOU>/);
      if (!edrpouMatch || !knownEdrpous.has(edrpouMatch[1])) continue;

      const record = parseSubjectLine(line);
      if (!record) continue;
      matched++;
      batch.set(record.edrpou, record);
      if (batch.size >= BATCH_SIZE) await flushBatch();

      if (processed % 200000 === 0) console.log(`  оброблено рядків: ${processed}, збігів: ${matched}`);
    }
    await flushBatch();

    console.log(`Завершено. Рядків оброблено: ${processed}, зіставлено з нашою базою: ${matched}`);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("Помилка синку ЄДР:", err);
  process.exit(1);
});
