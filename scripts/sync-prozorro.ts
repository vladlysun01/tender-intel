/**
 * sync-prozorro.ts
 *
 * Синхронізація тендерів з офіційного Prozorro REST API у Supabase.
 * Дані офіційно відкриті для вільного комерційного використання
 * (https://prozorro.gov.ua/openprocurement) — обовʼязкова лише
 * атрибуція джерела в публічному інтерфейсі продукту.
 *
 * Prozorro рекомендує безпечну частоту синхронізації — не частіше
 * ніж раз на 5 хвилин на процес. Цей скрипт розрахований на запуск
 * через cron (Vercel Cron / Supabase Edge Function) саме з таким інтервалом.
 *
 * Запуск локально для тесту: npx tsx scripts/sync-prozorro.ts
 */

import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";

const PROZORRO_API_BASE = "https://public-api.prozorro.gov.ua/api/2.5";
// Для тестування без ризику зачепити прод-дані спершу можна перемкнути на:
// const PROZORRO_API_BASE = "https://public-api-sandbox.prozorro.gov.ua/api/2.5";

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!, // service role — обхід RLS для запису синком, як і в TeacherPlan
  {
    realtime: {
      transport: ws as any, // цей скрипт не використовує realtime, але клієнт ініціалізує його завжди — на Node 20 йому потрібен цей поліфіл
    },
  }
);

// Курсор синку зберігаємо в окремій таблиці sync_state (offset, не входить у schema.sql —
// додати одним рядком: create table sync_state (key text primary key, value text);)
async function getLastOffset(): Promise<string | null> {
  const { data } = await supabase
    .from("sync_state")
    .select("value")
    .eq("key", "prozorro_offset")
    .maybeSingle();
  return data?.value ?? null;
}

async function saveOffset(offset: string) {
  await supabase
    .from("sync_state")
    .upsert({ key: "prozorro_offset", value: offset });
}

interface ProzorroTenderListItem {
  id: string;
  dateModified: string;
}

interface ProzorroTenderListResponse {
  data: ProzorroTenderListItem[];
  next_page?: { offset: string };
}

async function fetchTenderList(offset: string | null): Promise<ProzorroTenderListResponse> {
  const url = new URL(`${PROZORRO_API_BASE}/tenders`);
  url.searchParams.set("limit", "100"); // розмір пакета — контрольований парамметром limit
  if (offset) url.searchParams.set("offset", offset);

  const res = await fetch(url.toString());
  if (!res.ok) {
    throw new Error(`Prozorro API помилка: ${res.status} ${res.statusText}`);
  }
  return res.json();
}

async function fetchTenderDetails(tenderId: string) {
  const res = await fetch(`${PROZORRO_API_BASE}/tenders/${tenderId}`);
  if (!res.ok) {
    // Деякі тендери можуть бути видалені/приховані — не валимо весь синк через один запис
    console.warn(`Пропускаю тендер ${tenderId}: ${res.status}`);
    return null;
  }
  const body = await res.json();
  return body.data;
}

// Нормалізація сирого обʼєкта Prozorro у наші таблиці companies/buyers/tenders/tender_bids
async function upsertCompany(edrpou: string, name: string, address?: string, region?: string) {
  const { data: existing } = await supabase
    .from("companies")
    .select("id, total_bids")
    .eq("edrpou", edrpou)
    .maybeSingle();

  if (existing) {
    await supabase
      .from("companies")
      .update({ last_seen_at: new Date().toISOString(), total_bids: (existing.total_bids ?? 0) + 1 })
      .eq("id", existing.id);
    return existing.id;
  }

  const { data: inserted, error } = await supabase
    .from("companies")
    .insert({ edrpou, name, address, region, total_bids: 1 })
    .select("id")
    .single();

  if (error) throw error;
  return inserted.id;
}

async function upsertBuyer(edrpou: string, name: string, region?: string) {
  const { data: existing } = await supabase
    .from("buyers")
    .select("id")
    .eq("edrpou", edrpou)
    .maybeSingle();

  if (existing) return existing.id;

  const { data: inserted, error } = await supabase
    .from("buyers")
    .insert({ edrpou, name, region })
    .select("id")
    .single();

  if (error) throw error;
  return inserted.id;
}

async function processTender(raw: any) {
  const procuringEntity = raw.procuringEntity;
  const buyerId = await upsertBuyer(
    procuringEntity?.identifier?.id ?? "unknown",
    procuringEntity?.name ?? "Невідомий замовник",
    procuringEntity?.address?.region
  );

  await supabase.from("tenders").upsert({
    id: raw.id,
    title: raw.title ?? raw.tenderID,
    cpv_code: raw.items?.[0]?.classification?.id,
    category: raw.items?.[0]?.classification?.description,
    buyer_id: buyerId,
    estimated_value: raw.value?.amount,
    currency: raw.value?.currency ?? "UAH",
    status: raw.status,
    deadline: raw.tenderPeriod?.endDate ?? null,
    date_published: raw.datePublished ?? raw.dateModified,
    date_modified: raw.dateModified,
    raw_data: raw,
  });

  // Учасники/переможці — беремо з awards, якщо є
  const awards = raw.awards ?? [];
  for (const award of awards) {
    const supplier = award.suppliers?.[0];
    if (!supplier) continue;

    const companyId = await upsertCompany(
      supplier.identifier?.id ?? "unknown",
      supplier.name ?? "Невідома компанія",
      supplier.address?.streetAddress,
      supplier.address?.region
    );

    const isWinner = award.status === "active";

    await supabase.from("tender_bids").upsert(
      {
        tender_id: raw.id,
        company_id: companyId,
        bid_amount: award.value?.amount,
        is_winner: isWinner,
        date_submitted: award.date,
      },
      { onConflict: "tender_id,company_id" }
    );

    if (isWinner) {
      await supabase
        .from("companies")
        .update({ total_wins: 1 }) // TODO: замінити на atomic increment (rpc) при переході в прод
        .eq("id", companyId);
    }
  }
}

async function main() {
  console.log("Старт синхронізації Prozorro...");

  let offset: string | null;
  if (process.env.SYNC_FROM_NOW === "true") {
    // Offset у Prozorro API — це unix-час на початку рядка. Ставимо "зараз",
    // щоб пропустити всю стару історію і тягнути тільки свіжі тендери далі.
    offset = Math.floor(Date.now() / 1000).toString();
    console.log(`SYNC_FROM_NOW: стартуємо з поточного моменту (offset=${offset}), пропускаючи стару історію.`);
  } else {
    offset = await getLastOffset();
  }

  let totalProcessed = 0;

  // Обмежуємо кількість сторінок за один запуск скрипта — cron викликає це
  // регулярно, немає сенсу тягнути всю історію за один прохід
  const MAX_PAGES_PER_RUN = 20;

  for (let page = 0; page < MAX_PAGES_PER_RUN; page++) {
    const list = await fetchTenderList(offset);
    if (!list.data.length) break;

    for (const item of list.data) {
      const details = await fetchTenderDetails(item.id);
      if (details) {
        await processTender(details);
        totalProcessed++;
      }
    }

    if (!list.next_page?.offset) break;
    offset = list.next_page.offset;
    await saveOffset(offset);
  }

  console.log(`Синхронізацію завершено. Оброблено тендерів: ${totalProcessed}`);
}

main().catch((err) => {
  console.error("Помилка синхронізації:", err);
  process.exit(1);
});
