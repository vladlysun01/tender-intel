/**
 * backfill-company-contacts.ts
 *
 * Точковий (не повний ресинк) забір контактів для наших "важковаговиків"
 * (companies.total_bids >= 20) з офіційного Prozorro API.
 *
 * Ідея (сесія 2026-09-26): коли компанія ВИГРАЄ тендер, вона подає
 * контактну особу/email/телефон для реєстрації переможця — Prozorro
 * публікує це відкрито в award.suppliers[0].contactPoint. Той самий
 * механізм для замовників (procuringEntity.contactPoint) уже роками working
 * в scripts/sync-prozorro.ts (upsertBuyer) — тут той самий підхід, лише
 * для компаній-переможців, яких sync-prozorro.ts ніколи не читав.
 *
 * Не чіпає основний синк (він і так вимкнений, GH Actions schedule знято
 * за проханням користувача 2026-09-25) — це окремий одноразовий/періодичний
 * ручний прогін, що рефетчить ТІЛЬКИ вже відомі нам виграні тендер-id
 * (з tender_bids), не йде по всьому changelog. Нових рядків у тендер-таблиці
 * не додає — тільки UPDATE трьох текстових колонок в companies.
 *
 * Запуск: npx tsx scripts/backfill-company-contacts.ts
 * Ліміт компаній за прогін: BACKFILL_LIMIT (за замовч. 100)
 */

import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";

const PROZORRO_API_BASE = "https://public-api.prozorro.gov.ua/api/2.5";
const BACKFILL_LIMIT = process.env.BACKFILL_LIMIT ? parseInt(process.env.BACKFILL_LIMIT, 10) : 100;
const MAX_TENDERS_PER_COMPANY = 5; // пробуємо максимум 5 останніх перемог компанії, потім здаємось
const DELAY_MS = 350; // ввічливо до публічного API (той самий порядок, що й основний синк)

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  realtime: { transport: ws as any },
});

async function fetchTender(tenderId: string): Promise<any | null> {
  try {
    const res = await fetch(`${PROZORRO_API_BASE}/tenders/${tenderId}`);
    if (!res.ok) return null;
    const json = await res.json();
    return json.data ?? null;
  } catch {
    return null;
  }
}

async function main() {
  console.log(`Старт backfill контактів компаній (ліміт ${BACKFILL_LIMIT} за прогін)...`);

  const { data: companies, error } = await supabase
    .from("companies")
    .select("id, edrpou, name")
    .gte("total_bids", 20)
    .is("contact_email", null)
    .is("contact_phone", null)
    .order("total_wins", { ascending: false })
    .limit(BACKFILL_LIMIT);

  if (error) throw error;
  if (!companies || companies.length === 0) {
    console.log("Немає компаній без контактів у межах критерію — усе вже оброблено.");
    return;
  }

  let found = 0;
  let noContactInAwards = 0;
  let noWinningTenders = 0;

  for (const [i, company] of companies.entries()) {
    const { data: wins } = await supabase
      .from("tender_bids")
      .select("tender_id")
      .eq("company_id", company.id)
      .eq("is_winner", true)
      .order("date_submitted", { ascending: false })
      .limit(MAX_TENDERS_PER_COMPANY);

    if (!wins || wins.length === 0) {
      noWinningTenders++;
      console.log(`[${i + 1}/${companies.length}] ${company.name} → немає виграних тендерів у базі, пропуск`);
      continue;
    }

    let gotContact = false;
    for (const win of wins) {
      const tender = await fetchTender(win.tender_id);
      await sleep(DELAY_MS);
      if (!tender) continue;

      const awards = tender.awards ?? [];
      const award = awards.find((a: any) => a.suppliers?.[0]?.identifier?.id === company.edrpou);
      const contactPoint = award?.suppliers?.[0]?.contactPoint;
      if (contactPoint?.email || contactPoint?.telephone) {
        await supabase
          .from("companies")
          .update({
            contact_name: contactPoint.name ?? null,
            contact_email: contactPoint.email ?? null,
            contact_phone: contactPoint.telephone ?? null,
          })
          .eq("id", company.id);
        console.log(`[${i + 1}/${companies.length}] ${company.name} → ✓ ${contactPoint.email ?? "(без email)"} / ${contactPoint.telephone ?? "(без тел.)"}`);
        found++;
        gotContact = true;
        break;
      }
    }

    if (!gotContact) {
      noContactInAwards++;
      console.log(`[${i + 1}/${companies.length}] ${company.name} → контакт не публікувався в жодному з перевірених тендерів`);
    }
  }

  console.log("\nГотово.");
  console.log(`Перевірено компаній: ${companies.length}`);
  console.log(`Знайдено контакт: ${found}`);
  console.log(`Без виграних тендерів у нашій базі: ${noWinningTenders}`);
  console.log(`Виграні тендери є, але контакт не публікувався: ${noContactInAwards}`);
}

main();
