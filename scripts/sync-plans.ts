/**
 * sync-plans.ts
 *
 * Синхронізація "планів закупівель" з Prozorro — це наміри замовників
 * ще ДО офіційної публікації самого тендеру. Дає перевагу в часі: можна
 * побачити, що замовник планує закупівлю, ще до того, як тендер зʼявиться
 * в основному фіді.
 *
 * Окремий endpoint Prozorro API (/plans), та сама офіційна відкрита база.
 *
 * ВАЖЛИВО: перший запуск цього скрипта (без SYNC_DESCENDING) тягнув історію
 * з САМОГО ПОЧАТКУ Prozorro (плани ще з 2016 року) — той самий баг, що й
 * у sync-prozorro.ts спочатку. Плани з 2016-го не несуть жодної цінності
 * (або вже реалізувались тендером, або давно неактуальні) — тому тепер два
 * режими, за аналогією з sync-prozorro.ts:
 *
 * 1. Звичайний (cron) — SYNC_DESCENDING не задано. Курсор "plans_offset".
 *    SYNC_FROM_NOW=true — одноразово переставити курсор на "зараз".
 * 2. Backfill — SYNC_DESCENDING=true, SYNC_MAX_PLANS=N. Одноразовий прохід
 *    НАЗАД від сьогодні — щоб одразу мати кілька місяців актуальних планів,
 *    а не чекати, поки вони назбираються з нуля через cron. Курсор
 *    "plans_backfill_offset" — окремо від звичайного, щоб не змішувались.
 *
 * Запуск: npm run sync-plans  /  npm run backfill-plans
 */

import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";

const PROZORRO_API_BASE = "https://public-api.prozorro.gov.ua/api/2.5";

const SYNC_DESCENDING = process.env.SYNC_DESCENDING === "true";
const SYNC_MAX_PLANS = process.env.SYNC_MAX_PLANS ? parseInt(process.env.SYNC_MAX_PLANS, 10) : null;
const OFFSET_KEY = SYNC_DESCENDING ? "plans_backfill_offset" : "plans_offset";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { realtime: { transport: ws as any } }
);

async function getLastOffset(): Promise<string | null> {
  const { data } = await supabase.from("sync_state").select("value").eq("key", OFFSET_KEY).maybeSingle();
  return data?.value ?? null;
}

async function saveOffset(offset: string) {
  await supabase.from("sync_state").upsert({ key: OFFSET_KEY, value: offset });
}

// Та сама транзиентна мережева похибка (ECONNRESET тощо), що вже ловили в
// sync-prozorro.ts — 3 спроби з експоненційною паузою.
async function fetchWithRetry(url: string, attempts = 3): Promise<Response> {
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fetch(url);
    } catch (err) {
      if (i === attempts) throw err;
      await sleep(500 * 2 ** (i - 1));
    }
  }
  throw new Error("unreachable");
}

async function upsertBuyer(edrpou: string, name: string, region?: string) {
  const { data: existing } = await supabase.from("buyers").select("id").eq("edrpou", edrpou).maybeSingle();
  if (existing) return existing.id;
  const { data: inserted, error } = await supabase
    .from("buyers")
    .insert({ edrpou, name, region })
    .select("id")
    .single();
  if (error) throw error;
  return inserted.id;
}

async function processPlan(raw: any) {
  const entity = raw.tender?.procuringEntity ?? raw.procuringEntity;
  if (!entity) return;

  const buyerId = await upsertBuyer(
    entity.identifier?.id ?? "unknown",
    entity.name ?? "Невідомий замовник",
    entity.address?.region
  );

  const item = raw.tender?.items?.[0] ?? raw.items?.[0];

  await supabase.from("procurement_plans").upsert({
    id: raw.id,
    title: raw.tender?.title ?? item?.description ?? "Без назви",
    cpv_code: item?.classification?.id,
    category: item?.classification?.description,
    buyer_id: buyerId,
    budget: raw.budget?.amount ?? raw.tender?.value?.amount,
    currency: raw.budget?.currency ?? raw.tender?.value?.currency ?? "UAH",
    planned_date: raw.tender?.tenderPeriod?.startDate ?? null,
    date_published: raw.datePublished,
  });
}

async function main() {
  console.log(
    SYNC_DESCENDING
      ? `Старт backfill планів (від сьогодні углиб історії)${SYNC_MAX_PLANS ? `, ліміт ${SYNC_MAX_PLANS}` : ""}...`
      : "Старт синхронізації планів закупівель..."
  );

  let offset: string | null;
  if (process.env.SYNC_FROM_NOW === "true") {
    offset = Math.floor(Date.now() / 1000).toString();
    console.log(`SYNC_FROM_NOW: стартуємо з поточного моменту (offset=${offset}).`);
  } else {
    offset = await getLastOffset();
  }

  let totalProcessed = 0;
  const MAX_PAGES_PER_RUN = SYNC_MAX_PLANS ? Number.POSITIVE_INFINITY : 20;

  for (let page = 0; page < MAX_PAGES_PER_RUN; page++) {
    if (SYNC_MAX_PLANS && totalProcessed >= SYNC_MAX_PLANS) break;

    const url = new URL(`${PROZORRO_API_BASE}/plans`);
    url.searchParams.set("limit", "100");
    if (SYNC_DESCENDING) url.searchParams.set("descending", "1");
    if (offset) url.searchParams.set("offset", offset);

    const res = await fetchWithRetry(url.toString());
    if (!res.ok) {
      console.error(`Помилка API планів: ${res.status}`);
      break;
    }
    const list = await res.json();
    if (!list.data?.length) break;

    for (const item of list.data) {
      if (SYNC_MAX_PLANS && totalProcessed >= SYNC_MAX_PLANS) break;

      const detailRes = await fetchWithRetry(`${PROZORRO_API_BASE}/plans/${item.id}`);
      if (!detailRes.ok) continue;
      const body = await detailRes.json();

      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          await processPlan(body.data);
          totalProcessed++;
          break;
        } catch (err) {
          if (attempt === 3) console.warn(`Пропускаю план ${item.id}:`, (err as Error).message ?? err);
          else await sleep(500 * 2 ** (attempt - 1));
        }
      }
      if (SYNC_DESCENDING) await sleep(120);
    }

    if (!list.next_page?.offset) break;
    offset = list.next_page.offset;
    await saveOffset(offset);
  }

  console.log(`Синхронізацію планів завершено. Оброблено: ${totalProcessed}`);
}

main().catch((err) => {
  console.error("Помилка синхронізації планів:", err);
  process.exit(1);
});
