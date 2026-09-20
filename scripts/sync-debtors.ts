/**
 * sync-debtors.ts
 *
 * Зіставляє наші компанії (companies.edrpou) з відкритим Єдиним реєстром
 * боржників (Мін'юст, data.gov.ua, набір #29 — CSV, ~10.5 млн рядків,
 * оновлюється "негайно після внесення змін") — активні виконавчі
 * провадження. Той самий підхід, що sync-edr.ts: не імпортуємо всі
 * ~10.5 млн рядків, лише ЄДРПОУ, які вже є в нашій базі.
 *
 * На відміну від ЄДР — справжній CSV (лапки, екрановані лапки всередині
 * значень), тому НЕ регулярки, а csv-parse (стрімінговий парсер,
 * коректно обробляє це все — ризикувати самописним парсингом на
 * юридично значущих даних про борги не варто). Кодування — windows-1251.
 * Пастка джерела: заголовок файлу через ";", а самі рядки даних — через
 * "," (перевірено емпірично побайтово, не з документації) — див.
 * коментар нижче біля виклику parse().
 *
 * Один боржник (edrpou) може мати КІЛЬКА виконавчих проваджень одразу —
 * природне 1:N, тому debtor_records, не одна колонка як edr_extract.
 *
 * Розрахований на щотижневий запуск (.github/workflows/debtors-sync.yml).
 * DEBTORS_LOCAL_ZIP=/шлях/до/erb.zip — для локальної розробки.
 *
 * Запуск: npm run sync-debtors
 */

import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";
import { createReadStream, createWriteStream, existsSync, mkdtempSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { pipeline } from "stream/promises";
import { Extract as UnzipExtract } from "unzipper";
import { parse } from "csv-parse";

const DEBTORS_ZIP_URL =
  "https://data.gov.ua/dataset/783b9b50-faba-4cc9-a393-60485e395b1d/resource/e6ea76c1-01f4-4bd0-a282-7d92d6ecc2a1/download/29-ex_csv_erb.zip";

const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  realtime: { transport: ws as any },
});

async function downloadZip(destPath: string): Promise<void> {
  console.log("Завантажую реєстр боржників з data.gov.ua...");
  const res = await fetch(DEBTORS_ZIP_URL);
  if (!res.ok || !res.body) throw new Error(`Не вдалось завантажити: HTTP ${res.status}`);
  await pipeline(res.body as any, createWriteStream(destPath));
  console.log("Завантажено:", destPath);
}

async function unzipCsv(zipPath: string, destDir: string): Promise<string> {
  console.log("Розпаковую...");
  await pipeline(createReadStream(zipPath), UnzipExtract({ path: destDir }));
  const csvPath = path.join(destDir, "29-ex_csv_erb.csv");
  if (!existsSync(csvPath)) throw new Error(`Не знайдено CSV після розпакування в ${destDir}`);
  return csvPath;
}

async function main() {
  const workDir = mkdtempSync(path.join(tmpdir(), "debtors-sync-"));
  const zipPath = process.env.DEBTORS_LOCAL_ZIP || path.join(workDir, "erb.zip");

  try {
    if (!process.env.DEBTORS_LOCAL_ZIP) {
      await downloadZip(zipPath);
    } else {
      console.log("Використовую локальний файл:", zipPath);
    }

    const csvPath = await unzipCsv(zipPath, workDir);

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

    console.log("Читаю CSV (потоково)...");
    // Пастка джерела (знайдено емпірично, не з документації): заголовок
    // у файлі написаний через ";", а РЕАЛЬНІ рядки даних — через ",".
    // csv-parse з delimiter:";" і columns:true падав на 2-му рядку
    // ("Invalid Closing Quote... got ','"), бо намагався парсити дані
    // тим самим роздільником, що заголовок. Тому явно задаємо назви
    // колонок і пропускаємо рядок заголовка (from_line: 2) замість
    // покладатись на columns:true.
    const COLUMNS = [
      "DEBTOR_NAME",
      "DEBTOR_BIRTHDATE",
      "DEBTOR_CODE",
      "PUBLISHER",
      "ORG_NAME",
      "ORG_PHONE_NUM",
      "EMP_FULL_FIO",
      "EMP_PHONE_NUM",
      "EMAIL_ADDR",
      "VP_ORDERNUM",
      "VD_CAT",
    ];
    const parser = createReadStream(csvPath, { encoding: "binary" }).pipe(
      parse({
        delimiter: ",",
        columns: COLUMNS,
        from_line: 2,
        skip_empty_lines: true,
        relax_column_count: true,
        // Значення приходять latin1-байтами (encoding:"binary" вище) —
        // декодуємо windows-1251 самі нижче, csv-parse лишень токенізує.
      })
    );

    const decoder = new TextDecoder("windows-1251");
    function dec(s: string | undefined): string | null {
      if (!s) return null;
      const text = decoder.decode(Buffer.from(s, "binary")).trim();
      return text.length > 0 ? text : null;
    }

    let processed = 0;
    let matched = 0;
    let batch = new Map<string, any>();
    const BATCH_SIZE = 500;

    async function flushBatch() {
      if (batch.size === 0) return;
      const rows = [...batch.values()].map((r) => ({ ...r, synced_at: new Date().toISOString() }));
      const { error } = await supabase.from("debtor_records").upsert(rows, { onConflict: "edrpou,vp_ordernum" });
      if (error) console.error("Помилка запису пачки в debtor_records:", error.message);
      batch = new Map();
    }

    for await (const record of parser as any) {
      processed++;
      // DEBTOR_CODE у binary-режимі лишається просто цифрами (ASCII) —
      // decode тут не критичний, але для одноманітності теж через dec().
      const edrpou = dec(record.DEBTOR_CODE);
      if (!edrpou || !knownEdrpous.has(edrpou)) continue;

      const vpOrdernum = dec(record.VP_ORDERNUM) ?? `no-order-${processed}`;
      const key = `${edrpou}::${vpOrdernum}`;
      matched++;
      batch.set(key, {
        edrpou,
        debtor_name: dec(record.DEBTOR_NAME),
        vp_ordernum: vpOrdernum,
        vd_cat: dec(record.VD_CAT),
        org_name: dec(record.ORG_NAME),
      });
      if (batch.size >= BATCH_SIZE) await flushBatch();

      if (processed % 500000 === 0) console.log(`  оброблено рядків: ${processed}, збігів: ${matched}`);
    }
    await flushBatch();

    console.log(`Завершено. Рядків оброблено: ${processed}, зіставлено з нашою базою: ${matched}`);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("Помилка синку реєстру боржників:", err);
  process.exit(1);
});
