/**
 * scripts/sync-prozorro-sale.ts
 *
 * Синхронізація Prozorro.Продажі (аукціони приватизації, оренди землі,
 * продажу майна банкрутів тощо) — ОКРЕМЕ від основного Prozorro джерело
 * даних, досліджено й підтверджено 2026-09-17.
 *
 * https://procedure.prozorro.sale/api/search/procedures/byDateModified/
 * {дата} — публічний, без авторизації, та сама changelog-пагінація
 * (курсор = dateModified останнього запису), що й основний Prozorro.
 * АЛЕ на відміну від нього — тут ОДИН запит одразу віддає повний запис
 * (без окремого запиту деталей на кожен id), тож синк простіший і
 * дешевший по мережевих запитах.
 *
 * Запуск: npx tsx scripts/sync-prozorro-sale.ts
 * Одноразовий бекфіл: SYNC_MAX_LOTS=5000 npx tsx scripts/sync-prozorro-sale.ts
 *
 * Той самий захист від переповнення бази, що й у sync-prozorro.ts —
 * перевірка вільного місця перед і кожні 1000 записів під час бекфілу.
 *
 * ДОДАТКОВО (2026-09-18, за проханням користувача): окремий, вужчий
 * бюджет місця саме під цю фічу — крон спершу вмикається "для тестів"
 * з жорсткою стелею SALE_STORAGE_BUDGET_MB (типово 100 МБ, можна менше).
 * Перевіряється на КОЖНОМУ запуску (не лише при бекфілі) — на відміну
 * від загального 500-МБ ліміту бази, який рахується лише коли задано
 * SYNC_MAX_LOTS.
 */

import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";

const SALE_API_BASE = "https://procedure.prozorro.sale/api/search/procedures";
const SYNC_MAX_LOTS = process.env.SYNC_MAX_LOTS ? parseInt(process.env.SYNC_MAX_LOTS, 10) : null;
// Ліміт саме на кількість СТОРІНОК (запитів), а не записаних рядків —
// потрібен для точкового бекфілу (2026-09-18, радар переторгів), де
// переважна більшість сторінок може взагалі нічого не писати (фільтр
// "лише дійсні/повторні" нижче) і SYNC_MAX_LOTS ніколи не набереться,
// зате запитів до Prozorro.Sale піде набагато більше, ніж очікувалось.
const SYNC_MAX_PAGES = process.env.SYNC_MAX_PAGES ? parseInt(process.env.SYNC_MAX_PAGES, 10) : null;
// Окремий ключ курсора — для точкового бекфілу конкретного проміжку часу
// (не чіпаючи "prozorro_sale_offset", яким рухається живий крон з 30-хв
// розкладом; той самий бекфіл-запуск інакше збив би його прогрес назад).
const OFFSET_KEY = process.env.SYNC_OFFSET_KEY ?? "prozorro_sale_offset";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { realtime: { transport: ws as any } }
);

const STORAGE_LIMIT_MB = process.env.SUPABASE_STORAGE_LIMIT_MB
  ? parseInt(process.env.SUPABASE_STORAGE_LIMIT_MB, 10)
  : 500;
const MIN_FREE_PERCENT = 20;
let storageExhausted = false;

async function checkStorageHeadroom(): Promise<boolean> {
  const { data, error } = await supabase.rpc("get_db_size_info");
  if (error) {
    console.warn("Не вдалось перевірити місце на базі, пропускаю (fail-open):", error.message);
    return true;
  }
  const totalBytes = data?.[0]?.total_bytes ?? 0;
  const limitBytes = STORAGE_LIMIT_MB * 1024 * 1024;
  const freePercent = 100 - (totalBytes / limitBytes) * 100;
  console.log(`Місце на базі: ${data?.[0]?.total_pretty} з ${STORAGE_LIMIT_MB} МБ (${freePercent.toFixed(1)}% вільно).`);
  if (freePercent < MIN_FREE_PERCENT) {
    console.error(`СТОП: вільного місця ${freePercent.toFixed(1)}% — менше вимоги ${MIN_FREE_PERCENT}%.`);
    storageExhausted = true;
    return false;
  }
  return true;
}

// Бюджет конкретно під sale_lots/sale_lot_bids/sale_lot_subscriptions/
// sale_lot_alert_log — незалежно від того, скільки вільного місця лишає
// загальний 500-МБ ліміт. За замовчуванням 100 МБ (тестовий масштаб).
const SALE_STORAGE_BUDGET_MB = process.env.SALE_STORAGE_BUDGET_MB
  ? parseInt(process.env.SALE_STORAGE_BUDGET_MB, 10)
  : 100;

async function checkSaleStorageBudget(): Promise<boolean> {
  const { data, error } = await supabase.rpc("get_sale_storage_info");
  if (error) {
    console.warn("Не вдалось перевірити бюджет місця для sale_lots, пропускаю (fail-open):", error.message);
    return true;
  }
  const totalBytes = data?.[0]?.total_bytes ?? 0;
  const budgetBytes = SALE_STORAGE_BUDGET_MB * 1024 * 1024;
  const usedPercent = (totalBytes / budgetBytes) * 100;
  console.log(`Місце під Prozorro.Продажі: ${data?.[0]?.total_pretty} з бюджету ${SALE_STORAGE_BUDGET_MB} МБ (${usedPercent.toFixed(1)}%).`);
  if (totalBytes >= budgetBytes) {
    console.error(`СТОП: бюджет ${SALE_STORAGE_BUDGET_MB} МБ вичерпано.`);
    storageExhausted = true;
    return false;
  }
  return true;
}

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

async function getLastOffset(): Promise<string> {
  const { data } = await supabase.from("sync_state").select("value").eq("key", OFFSET_KEY).maybeSingle();
  // Початковий курсор — глибоко в минуле, щоб перший запуск підхопив
  // усю доступну історію, а не тільки "з зараз".
  return data?.value ?? "2015-01-01T00:00:00";
}

async function saveOffset(offset: string) {
  await supabase.from("sync_state").upsert({ key: OFFSET_KEY, value: offset });
}

// Ukrainian-first текстове поле Prozorro.Sale — {uk_UA, en_US, ...} чи
// просто рядок в старіших записах.
function localized(field: any): string | null {
  if (!field) return null;
  if (typeof field === "string") return field;
  return field.uk_UA ?? field.en_US ?? Object.values(field)[0] ?? null;
}

function mapLot(raw: any) {
  // Площа — з першої позиції лота (itemProps): totalBuildingArea (будівлі)
  // чи landArea (земля) чи totalObjectArea, залежно від типу майна.
  // Потрібна для майбутньої статистики "ціна за м²" (2026-09-18, поки
  // відкладено до накопичення достатньої кількості лотів).
  const firstItem = raw.items?.[0];
  const props = firstItem?.itemProps ?? {};
  const areaM2 = props.totalBuildingArea ?? props.landArea ?? props.totalObjectArea ?? null;

  // Адреса РЕАЛЬНОГО об'єкта (items[0].address) — а не юридична адреса
  // продавця (sellingEntity.address)! Знайдено 2026-09-18: реальний лот
  // "Довгострокова оренда... у смт Новомиколаївка Запорізької області"
  // геокодувався на Хрещатик, 22 у Києві — юридичну адресу продавця
  // (Укрпошти), бо саме її й брали. items[].address — окреме поле в
  // Prozorro.Sale саме для розташування самого майна, є майже завжди
  // (перевірено і на нерухомості, і на металобрухті/залізничних вантажах
  // — там просто збігається з адресою продавця, а не тому що поля нема).
  // sellingEntity.address лишається запасним варіантом, якщо в items
  // адреси раптом нема.
  const itemAddress = firstItem?.address;
  const sellerAddress = raw.sellingEntity?.address;

  // Кадастровий номер ділянки — САМ номер (текстовий ідентифікатор), не
  // межі/полігон. Публікує сам Prozorro.Продажі як звичайне поле лота
  // (items[].additionalClassifications, scheme "cadastralNumber") — на
  // відміну від Публічної кадастрової карти (де саме межі), це не
  // зачіпається воєнними обмеженнями. Є переважно на лотах із землею.
  const cadastralNumber =
    firstItem?.additionalClassifications?.find((c: any) => c.scheme === "cadastralNumber")?.id ?? null;

  return {
    id: raw._id,
    auction_id: raw.auctionId ?? null,
    title: localized(raw.title) ?? "Без назви",
    description: localized(raw.description),
    selling_method: raw.sellingMethod ?? null,
    status: raw.status ?? null,
    value_amount: raw.value?.amount ?? null,
    currency: raw.value?.currency ?? "UAH",
    seller_name: localized(raw.sellingEntity?.identifier?.legalName) ?? localized(raw.sellingEntity?.name),
    seller_edrpou: raw.sellingEntity?.identifier?.id ?? null,
    region: localized(itemAddress?.region) ?? localized(sellerAddress?.region),
    locality: localized(itemAddress?.locality) ?? localized(sellerAddress?.locality),
    street_address: localized(itemAddress?.streetAddress) ?? localized(sellerAddress?.streetAddress),
    tender_period_end: raw.tenderPeriod?.endDate ?? null,
    auction_start: raw.auctionPeriod?.startDate ?? null,
    date_published: raw.datePublished ?? null,
    date_modified: raw.dateModified ?? null,
    area_m2: areaM2,
    item_type: props.itemPropsType ?? null,
    // "previousAuctionId" НІКОЛИ не існував як реальне поле (перевірено
    // 2026-09-18 — усі записи мовчки писали null) — справжній механізм
    // повторних виставків: lotId (спільний для всіх спроб продажу того
    // самого активу) + tenderAttempts (номер спроби). previous_auction_id
    // лишається в схемі як застарілий null-стовпець, нові записи його
    // просто не заповнюють.
    lot_group_id: raw.lotId ?? null,
    attempt_number: raw.tenderAttempts ?? null,
    cadastral_number: cadastralNumber,
  };
}

// Повна історія торгу — ХТО брав участь і за скільки, хто переміг.
// Особисті дані учасників (адреса/email/телефон/ПІБ контактної особи)
// Prozorro.Sale САМ маскує зірочками в публічному API (перевірено
// 2026-09-18) — лишається тільки назва компанії й ЄДРПОУ, інституційні
// дані, як і в tender_bids основного синку.
function mapBids(raw: any): any[] {
  const bids = raw.bids ?? [];
  const awards = raw.awards ?? [];
  // bidId переможного award (status active) — щоб позначити is_winner.
  const winningBidIds = new Set(
    awards.filter((a: any) => a.status === "active").map((a: any) => a.bidId)
  );

  return bids.map((bid: any) => {
    const bidder = bid.bidders?.[0];
    return {
      lot_id: raw._id,
      bidder_name: localized(bidder?.name) ?? localized(bidder?.identifier?.legalName),
      bidder_edrpou: bidder?.identifier?.id ?? null,
      bid_amount: bid.initialValueAmount ?? null,
      is_winner: winningBidIds.has(bid.id),
      date_submitted: bid.datePublished ?? null,
    };
  });
}

async function main() {
  console.log(`Старт синхронізації Prozorro.Продажі${SYNC_MAX_LOTS ? `, ліміт ${SYNC_MAX_LOTS} лотів` : ""}...`);

  // Бюджет фічі перевіряється завжди, навіть на звичайному інкрементальному
  // запуску з крону (не лише при явному бекфілі).
  const budgetOkay = await checkSaleStorageBudget();
  if (!budgetOkay) {
    console.error("Синк не почато: бюджет місця під Prozorro.Продажі вичерпано.");
    return;
  }

  if (SYNC_MAX_LOTS) {
    const okay = await checkStorageHeadroom();
    if (!okay) {
      console.error("Backfill не почато: недостатньо вільного місця.");
      return;
    }
  }

  let offset = await getLastOffset();
  let totalProcessed = 0;
  const MAX_PAGES = SYNC_MAX_PAGES ?? (SYNC_MAX_LOTS ? Number.POSITIVE_INFINITY : 20);

  for (let page = 0; page < MAX_PAGES; page++) {
    if (SYNC_MAX_LOTS && totalProcessed >= SYNC_MAX_LOTS) break;
    if (storageExhausted) break;

    const url = `${SALE_API_BASE}/byDateModified/${encodeURIComponent(offset)}?limit=100`;
    const res = await fetchWithRetry(url);
    if (!res.ok) {
      console.error(`Prozorro.Sale API помилка: ${res.status} ${res.statusText}`);
      break;
    }
    const items: any[] = await res.json();
    if (!items || items.length === 0) break;

    const rows = items.map(mapLot);

    // 2026-09-18, за проханням користувача: переважна більшість архіву —
    // давно завершені/скасовані/невдалі торги (unsuccessful — 26К+ рядків
    // проти лише сотні дійсних), і саме вони спантеличували користувача на
    // карті ("це вже закінчилось у 2019?"). Далі в базу заводимо НОВІ
    // (раніше не бачені) лоти лише якщо вони АБО ще дійсні (status починається
    // з "active"), АБО це вже ПОВТОРНИЙ виставок (attempt_number >= 2) —
    // такий лот цінний сам собою для радара переторгів незалежно від
    // фінального статусу (саме факт другої спроби — сигнал), на відміну
    // від рядового одноразового "не відбувся" першого виставку. ЛОТИ, ЯКІ
    // ВЖЕ Є в нашій базі, апдейтимо завжди — інакше вже завантажений
    // active-лот, що згодом реально завершиться на Prozorro.Sale, назавжди
    // застряг би в нас зі старим статусом "active".
    const { data: existingRows } = await supabase
      .from("sale_lots")
      .select("id")
      .in("id", rows.map((r) => r.id));
    const existingIds = new Set((existingRows ?? []).map((r) => r.id));
    const rowsToUpsert = rows.filter(
      (r) => existingIds.has(r.id) || (r.status ?? "").startsWith("active") || (r.attempt_number ?? 0) >= 2
    );

    if (rowsToUpsert.length === 0) {
      // Нічого дійсного в цій сторінці — просто рухаємось далі курсором,
      // без запису.
    } else {
      const { error } = await supabase.from("sale_lots").upsert(rowsToUpsert, { onConflict: "id" });
      if (error) {
        console.error("Помилка запису пачки:", error.message);
      } else {
        totalProcessed += rowsToUpsert.length;
        if (totalProcessed % 500 < 100) console.log(`...оброблено ${totalProcessed} лотів`);
        if (SYNC_MAX_LOTS && totalProcessed % 1000 < 100) await checkStorageHeadroom();
        if (totalProcessed % 200 < 100) {
          const stillOkay = await checkSaleStorageBudget();
          if (!stillOkay) break;
        }

        // Ставки — окремо, лот за лотом (delete+insert, як tender_items в
        // основному синку, щоб не плодити дублі при повторній обробці) —
        // лише для лотів, які реально записали вище.
        const upsertedIds = new Set(rowsToUpsert.map((r) => r.id));
        for (const raw of items) {
          if (!upsertedIds.has(raw._id)) continue;
          const bids = mapBids(raw);
          if (bids.length === 0) continue;
          await supabase.from("sale_lot_bids").delete().eq("lot_id", raw._id);
          await supabase.from("sale_lot_bids").insert(bids);
        }
      }
    }

    offset = items[items.length - 1].dateModified;
    await saveOffset(offset);

    if (items.length < 100) break; // остання сторінка
    if (SYNC_MAX_LOTS) await sleep(120);
  }

  // Зведення продавців (sale_seller_stats, 2026-09-25) — "Досьє продавця"
  // рахує це наживо кожен запит було б знову тайм-аутом (11с GROUP BY на
  // 128К+ рядках, впиралось у statement timeout PostgREST). Оновлюємо тут,
  // а не на кожен візит сторінки.
  const { error: refreshError } = await supabase.rpc("refresh_sale_seller_stats");
  if (refreshError) console.error("Не вдалось оновити sale_seller_stats:", refreshError);

  // Те саме для трендів цін по категоріях (2026-09-25) — та сама причина.
  const { error: trendRefreshError } = await supabase.rpc("refresh_sale_method_trend_stats");
  if (trendRefreshError) console.error("Не вдалось оновити sale_method_trend_stats:", trendRefreshError);

  // Те саме для лічильників категорій на /sales-category (2026-09-25,
  // SEO-двійник /category) — live GROUP BY по всій таблиці був нестабільним
  // через PostgREST (то 200 за 2.1с, то timeout за 3.2с на тому самому
  // запиті без змін).
  const { error: categoryRefreshError } = await supabase.rpc("refresh_sale_category_stats");
  if (categoryRefreshError) console.error("Не вдалось оновити sale_category_stats:", categoryRefreshError);

  console.log(`Синхронізацію Prozorro.Продажі завершено. Оброблено: ${totalProcessed}`);
}

main().catch((err) => {
  console.error("Помилка синхронізації Prozorro.Продажі:", err);
  process.exit(1);
});
