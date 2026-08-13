/**
 * sync-plans.ts
 *
 * Синхронізація "планів закупівель" з Prozorro — це наміри замовників
 * ще ДО офіційної публікації самого тендеру. Дає перевагу в часі: можна
 * побачити, що замовник пл*анує закупівлю, ще до того, як тендер зʼявиться
 * в основному фіді.
 *
 * Окремий endpoint Prozorro API (/plans), та сама офіційна відкрита база.
 *
 * Запуск: npm run sync-plans
 */

import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";

const PROZORRO_API_BASE = "https://public-api.prozorro.gov.ua/api/2.5";

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { realtime: { transport: ws as any } }
);

async function getLastOffset(): Promise<string | null> {
  const { data } = await supabase
    .from("sync_state")
    .select("value")
    .eq("key", "plans_offset")
    .maybeSingle();
  return data?.value ?? null;
}

async function saveOffset(offset: string) {
  await supabase.from("sync_state").upsert({ key: "plans_offset", value: offset });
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
    raw_data: raw,
  });
}

async function main() {
  console.log("Старт синхронізації планів закупівель...");
  let offset = await getLastOffset();
  let totalProcessed = 0;
  const MAX_PAGES_PER_RUN = 20;

  for (let page = 0; page < MAX_PAGES_PER_RUN; page++) {
    const url = new URL(`${PROZORRO_API_BASE}/plans`);
    url.searchParams.set("limit", "100");
    if (offset) url.searchParams.set("offset", offset);

    const res = await fetch(url.toString());
    if (!res.ok) {
      console.error(`Помилка API планів: ${res.status}`);
      break;
    }
    const list = await res.json();
    if (!list.data?.length) break;

    for (const item of list.data) {
      const detailRes = await fetch(`${PROZORRO_API_BASE}/plans/${item.id}`);
      if (!detailRes.ok) continue;
      const body = await detailRes.json();
      await processPlan(body.data);
      totalProcessed++;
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
