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
 *
 * ДВА РЕЖИМИ:
 * 1. Звичайний (cron) — SYNC_DESCENDING не задано. Йде ВПЕРЕД по офіційному
 *    changelog-фіду Prozorro (changelog розрахований саме на регулярний
 *    постійний синк, а не на одноразове глибоке скачування). Курсор — sync_state
 *    ключ "prozorro_offset". SYNC_FROM_NOW=true — одноразово переставити
 *    курсор на "зараз", щоб пропустити всю стару історію.
 * 2. Backfill — SYNC_DESCENDING=true. Одноразовий прохід НАЗАД у минуле від
 *    сьогодні (через ?descending=1), щоб швидко наповнити щойно створену
 *    базу тестовими даними. Курсор — окремий ключ "prozorro_backfill_offset",
 *    щоб не зіштовхнутися з курсором звичайного cron-синку. Зупиняється,
 *    коли оброблено SYNC_MAX_TENDERS тендерів (напр. npm run backfill).
 *
 * ROADMAP-20/21/22 (2026-10-03) — крім тендеру/учасників, тепер пишемо ще
 * procurement_method_type (тип процедури — поле існувало в схемі з початку,
 * але жодного разу не заповнювалось), complaints (скарги на АМКУ — три
 * можливі джерела: tender.complaints[]/awards[].complaints[]/
 * cancellations[].complaints[]) і contracts (договори). Схема обох нових
 * таблиць підтверджена живим запитом до Prozorro API, не здогадка.
 *
 * ТРЕТІЙ РЕЖИМ — SYNC_HISTORICAL_SAMPLE=true (разом із SYNC_DESCENDING=true):
 * Prozorro публікує 15-20 тис. тендерів ЩОДНЯ — це означає, що навіть
 * backfill на 25 тис. тендерів вміщається в 1-2 доби реального часу, без
 * жодного розкиду по місяцях. Графікам динаміки цін (get_category_price_trend)
 * потрібна історія за кілька місяців, а не просто велика кількість записів.
 * Тому цей режим не йде суцільним потоком назад, а "стрибає" по offset'ах
 * (offset у Prozorro — unix-час, можна підставити довільну дату) в середину
 * кожного з останніх HISTORICAL_MONTHS місяців і тягне звідти невеликий
 * зразок HISTORICAL_SAMPLE_PER_MONTH тендерів. npm run sample-history.
 */

import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";

const PROZORRO_API_BASE = "https://public-api.prozorro.gov.ua/api/2.5";
// Для тестування без ризику зачепити прод-дані спершу можна перемкнути на:
// const PROZORRO_API_BASE = "https://public-api-sandbox.prozorro.gov.ua/api/2.5";

const SYNC_DESCENDING = process.env.SYNC_DESCENDING === "true";
const SYNC_MAX_TENDERS = process.env.SYNC_MAX_TENDERS ? parseInt(process.env.SYNC_MAX_TENDERS, 10) : null;
const OFFSET_KEY = SYNC_DESCENDING ? "prozorro_backfill_offset" : "prozorro_offset";

const SYNC_HISTORICAL_SAMPLE = process.env.SYNC_HISTORICAL_SAMPLE === "true";
const HISTORICAL_MONTHS = process.env.HISTORICAL_MONTHS ? parseInt(process.env.HISTORICAL_MONTHS, 10) : 12;
const HISTORICAL_SAMPLE_PER_MONTH = process.env.HISTORICAL_SAMPLE_PER_MONTH
  ? parseInt(process.env.HISTORICAL_SAMPLE_PER_MONTH, 10)
  : 300;

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Жорстка вимога від користувача (після минулої аварії — база "лягла",
// бо скінчилось місце на free-тарифі Supabase): під час bulk backfill'у
// завжди тримати мінімум 15-20% вільного місця. Postgres не знає ліміт
// тарифного плану (це платформне обмеження) — задаємо його явно, за
// замовчуванням 500 МБ (free tier Supabase). Якщо тариф інший — передати
// SUPABASE_STORAGE_LIMIT_MB.
const STORAGE_LIMIT_MB = process.env.SUPABASE_STORAGE_LIMIT_MB
  ? parseInt(process.env.SUPABASE_STORAGE_LIMIT_MB, 10)
  : 500;
const MIN_FREE_PERCENT = 20; // зупиняємось ще ДО того, як вільного місця стане менше 15-20%
let storageExhausted = false; // виставляється checkStorageHeadroom(), читається обома циклами main()

async function checkStorageHeadroom(): Promise<boolean> {
  const { data, error } = await supabase.rpc("get_db_size_info");
  if (error) {
    // Функція get_db_size_info() зʼявляється лише після відповідної
    // міграції — якщо її ще не застосовано, не блокуємо синк повністю,
    // але гучно попереджаємо, бо це саме та перевірка, що має захистити
    // від повторної аварії.
    console.warn(
      "Не вдалось перевірити розмір бази (get_db_size_info відсутня? застосуй міграцію 20260912090000):",
      error.message
    );
    return true;
  }
  const totalBytes = data?.[0]?.total_bytes ?? 0;
  const limitBytes = STORAGE_LIMIT_MB * 1024 * 1024;
  const usedPercent = (totalBytes / limitBytes) * 100;
  const freePercent = 100 - usedPercent;
  console.log(
    `Місце на базі: ${data?.[0]?.total_pretty ?? totalBytes} з ${STORAGE_LIMIT_MB} МБ ліміту (${usedPercent.toFixed(1)}% зайнято, ${freePercent.toFixed(1)}% вільно).`
  );
  if (freePercent < MIN_FREE_PERCENT) {
    console.error(
      `СТОП: вільного місця залишилось ${freePercent.toFixed(1)}% — менше вимоги ${MIN_FREE_PERCENT}%. Зупиняю backfill, щоб не повторити минулу аварію.`
    );
    storageExhausted = true;
    return false;
  }
  return true;
}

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
    .eq("key", OFFSET_KEY)
    .maybeSingle();
  return data?.value ?? null;
}

async function saveOffset(offset: string) {
  await supabase
    .from("sync_state")
    .upsert({ key: OFFSET_KEY, value: offset });
}

interface ProzorroTenderListItem {
  id: string;
  dateModified: string;
}

interface ProzorroTenderListResponse {
  data: ProzorroTenderListItem[];
  next_page?: { offset: string };
}

// Довгий backfill (тисячі запитів поспіль) рано чи пізно натрапляє на
// звичайний мережевий збій (ECONNRESET тощо) — без ретраю це валило весь
// прогрес одним фейлом. 3 спроби з експоненційною паузою на будь-яку
// мережеву помилку (не на 4xx/5xx від самого Prozorro — ті обробляються
// викликачем окремо, це не транзиентна проблема).
async function fetchWithRetry(url: string, attempts = 3): Promise<Response> {
  for (let i = 1; i <= attempts; i++) {
    try {
      return await fetch(url);
    } catch (err) {
      if (i === attempts) throw err;
      const delayMs = 500 * 2 ** (i - 1); // 500мс, 1с, 2с...
      console.warn(`Мережева помилка (спроба ${i}/${attempts}), повтор через ${delayMs}мс:`, (err as Error).message);
      await sleep(delayMs);
    }
  }
  throw new Error("unreachable"); // TypeScript не бачить, що цикл завжди повертає або кидає
}

async function fetchTenderList(offset: string | null): Promise<ProzorroTenderListResponse> {
  const url = new URL(`${PROZORRO_API_BASE}/tenders`);
  url.searchParams.set("limit", "100"); // розмір пакета — контрольований парамметром limit
  if (SYNC_DESCENDING) url.searchParams.set("descending", "1"); // backfill: від сьогодні углиб історії
  if (offset) url.searchParams.set("offset", offset);

  const res = await fetchWithRetry(url.toString());
  if (!res.ok) {
    throw new Error(`Prozorro API помилка: ${res.status} ${res.statusText}`);
  }
  return res.json();
}

async function fetchTenderDetails(tenderId: string) {
  const res = await fetchWithRetry(`${PROZORRO_API_BASE}/tenders/${tenderId}`);
  if (!res.ok) {
    // Деякі тендери можуть бути видалені/приховані — не валимо весь синк через один запис
    console.warn(`Пропускаю тендер ${tenderId}: ${res.status}`);
    return null;
  }
  const body = await res.json();
  return body.data;
}

// Нормалізація сирого обʼєкта Prozorro у наші таблиці companies/buyers/tenders/tender_bids
// total_bids/total_wins тут НЕ чіпаємо — рахує тригер recalc_company_stats()
// напряму з tender_bids (завжди коректно, навіть при повторній обробці
// того самого тендеру backfill'ом).
//
// companyCache/buyerCache (edrpou -> id) — знайдено емпірично 2026-09-21,
// чому кожен cron-прогін займав 30-80 хв: та сама компанія/замовник
// зустрічається в БАГАТЬОХ тендерах поспіль (один замовник публікує сотні
// тендерів), а без кешу скрипт робив SELECT+upsert НАЖИВО на КОЖЕН тендер
// заново, навіть щойно перевіривши той самий ЄДРПОУ секунду тому — зайві
// послідовні мережеві round-trip'и, помножені на ~2000 тендерів за прогін.
// Кеш живе лише в межах ОДНОГО прогону (Map у пам'яті процесу) — не
// змінює, ЩО записується в базу, лише прибирає повторні читання. За
// компанією (не замовником) last_seen_at усе одно оновлюємо щоразу, коли
// компанія вже в кеші — рядок дешевий, а точність "коли востаннє бачили"
// важливіша для кеша, ніж економія одного UPDATE.
async function upsertCompany(edrpou: string, name: string, address: string | undefined, region: string | undefined, cache: Map<string, string>) {
  const cached = cache.get(edrpou);
  if (cached) {
    await supabase.from("companies").update({ last_seen_at: new Date().toISOString() }).eq("id", cached);
    return cached;
  }

  const { data: existing } = await supabase
    .from("companies")
    .select("id")
    .eq("edrpou", edrpou)
    .maybeSingle();

  if (existing) {
    await supabase.from("companies").update({ last_seen_at: new Date().toISOString() }).eq("id", existing.id);
    cache.set(edrpou, existing.id);
    return existing.id;
  }

  const { data: inserted, error } = await supabase
    .from("companies")
    .insert({ edrpou, name, address, region })
    .select("id")
    .single();

  if (error) throw error;
  cache.set(edrpou, inserted.id);
  return inserted.id;
}

// Prozorro procuringEntity.kind не мапиться 1:1 на бажані ярлики ('школа',
// 'лікарня' тощо — це своя класифікація) — kind там радше про рівень/тип
// органу закупівлі (authority/central/social/special/defense/general...).
// Тому головне джерело класифікації — ключові слова в НАЗВІ замовника
// (найнадійніший спосіб знайти школи/лікарні, що і було первинною ціллю),
// а raw kind — лише запасний варіант, якщо назва нічого не підказала.
function classifyBuyerType(name: string, kind?: string | null): string | null {
  const n = (name ?? "").toLowerCase();
  if (/заклад.*освіт|шкіл|ліце[йю]|гімназі|навчально-виховн|нвк\b/.test(n)) return "школа";
  if (/дитяч(ий|ого)?\s*садок|дошкільн|днз\b/.test(n)) return "дитсадок";
  if (/лікарн|поліклінік|медичн|клінічн|шпитал/.test(n)) return "лікарня";
  if (/університет|коледж|технікум|інститут|академі/.test(n)) return "внз";
  if (/військов|збройн|оборон/.test(n)) return "військова частина";
  if (/виконавч.*ком|рад[аи]\b|адміністраці/.test(n)) return "держорган";
  if (kind === "authority" || kind === "central") return "держорган";
  if (kind === "defense") return "оборонна установа";
  if (kind === "social") return "соціальна установа";
  if (kind === "general") return "комунальне підприємство";
  // "special"/"other" та інші прозорівські значення kind без чіткого
  // українського відповідника — краще лишити незаповненим, ніж писати
  // сире англійське слово в поле, де очікуються українські лейбли.
  return null;
}

async function upsertBuyer(
  edrpou: string,
  name: string,
  region: string | undefined,
  contactPoint: { name?: string; email?: string; telephone?: string } | undefined,
  kind: string | undefined,
  address: { streetAddress?: string; locality?: string; postalCode?: string } | undefined,
  cache: Map<string, string>
) {
  // Кеш-хіт — той самий замовник уже опрацьований цього прогону, пропускаємо
  // повторний SELECT+UPDATE (той самий заклад публікує сотні тендерів
  // поспіль; будь-яка реальна зміна контактів/типу підхопиться наступним
  // прогоном, коли кеш почнеться заново).
  const cached = cache.get(edrpou);
  if (cached) return cached;

  const buyerType = classifyBuyerType(name, kind);
  const patch = {
    contact_name: contactPoint?.name ?? undefined,
    contact_email: contactPoint?.email ?? undefined,
    contact_phone: contactPoint?.telephone ?? undefined,
    buyer_type: buyerType ?? undefined,
    street_address: address?.streetAddress ?? undefined,
    locality: address?.locality ?? undefined,
    postal_code: address?.postalCode ?? undefined,
  };
  // undefined-поля Supabase просто не чіпає при update — не затираємо вже
  // наявні значення відсутніми в цьому конкретному тендері даними.
  const definedPatch = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));

  const { data: existing } = await supabase
    .from("buyers")
    .select("id")
    .eq("edrpou", edrpou)
    .maybeSingle();

  if (existing) {
    if (Object.keys(definedPatch).length > 0) {
      await supabase.from("buyers").update(definedPatch).eq("id", existing.id);
    }
    cache.set(edrpou, existing.id);
    return existing.id;
  }

  const { data: inserted, error } = await supabase
    .from("buyers")
    .insert({ edrpou, name, region, ...definedPatch })
    .select("id")
    .single();

  if (error) throw error;
  cache.set(edrpou, inserted.id);
  return inserted.id;
}

async function processTender(raw: any, buyerCache: Map<string, string>, companyCache: Map<string, string>) {
  const procuringEntity = raw.procuringEntity;
  const buyerId = await upsertBuyer(
    procuringEntity?.identifier?.id ?? "unknown",
    procuringEntity?.name ?? "Невідомий замовник",
    procuringEntity?.address?.region,
    procuringEntity?.contactPoint,
    procuringEntity?.kind,
    procuringEntity?.address,
    buyerCache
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
    // ROADMAP-20 (2026-10-03) — поле є в схемі з початку, але sync його
    // ніколи не писав (перевірено: 100% NULL на всіх 141К рядках). Значення
    // підтверджені живим запитом до Prozorro API: "priceQuotation",
    // "closeFrameworkAgreementSelectionUA" тощо.
    procurement_method_type: raw.procurementMethodType ?? null,
    deadline: raw.tenderPeriod?.endDate ?? null,
    date_published: raw.datePublished ?? raw.dateModified,
    date_modified: raw.dateModified,
    tender_number: raw.tenderID ?? null,
  });

  // Учасники/переможці — беремо з awards, якщо є
  const awards = raw.awards ?? [];
  // ROADMAP-22 — awardID -> companyId, щоб нижче резолвити company_id для
  // contracts (у contract.suppliers часто порожньо для простих процедур,
  // напр. priceQuotation — перевірено живим запитом 2026-10-03, тому
  // company_id контракту береться саме через цю мапу, не з самого контракту).
  const awardIdToCompanyId = new Map<string, string>();
  for (const award of awards) {
    const supplier = award.suppliers?.[0];
    if (!supplier) continue;

    const companyId = await upsertCompany(
      supplier.identifier?.id ?? "unknown",
      supplier.name ?? "Невідома компанія",
      supplier.address?.streetAddress,
      supplier.address?.region,
      companyCache
    );
    if (award.id) awardIdToCompanyId.set(award.id, companyId);

    const isWinner = award.status === "active";

    // total_wins/total_bids на companies перерахує тригер recalc_company_stats()
    // одразу після цього upsert — тут більше нічого руками не рахуємо.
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
  }

  // ROADMAP-21 (2026-10-03) — скарги на АМКУ, три можливі джерела в
  // сирому тендері (схема підтверджена живим curl на реальний тендер із
  // populated complaints): tender.complaints[], tender.awards[].complaints[],
  // tender.cancellations[].complaints[]. author.identifier.id — ЄДРПОУ
  // скаржника, пряма атрибуція компанії без додаткового джойну.
  const complaintEntries: { source: string; complaint: any }[] = [
    ...(raw.complaints ?? []).map((c: any) => ({ source: "tender", complaint: c })),
    ...awards.flatMap((a: any) => (a.complaints ?? []).map((c: any) => ({ source: "award", complaint: c }))),
    ...((raw.cancellations ?? []) as any[]).flatMap((cc: any) =>
      (cc.complaints ?? []).map((c: any) => ({ source: "cancellation", complaint: c }))
    ),
  ];
  for (const { source, complaint } of complaintEntries) {
    if (!complaint?.id) continue;
    let companyId: string | null = null;
    const authorEdrpou = complaint.author?.identifier?.id;
    if (authorEdrpou) {
      companyId = await upsertCompany(
        authorEdrpou,
        complaint.author?.name ?? "Невідома компанія",
        complaint.author?.address?.streetAddress,
        complaint.author?.address?.region,
        companyCache
      );
    }
    await supabase.from("complaints").upsert({
      id: complaint.id,
      tender_id: raw.id,
      source,
      complaint_number: complaint.complaintID ?? null,
      status: complaint.status ?? null,
      type: complaint.type ?? null,
      company_id: companyId,
      author_name: complaint.author?.name ?? null,
      title: complaint.title ?? null,
      date_submitted: complaint.dateSubmitted ?? null,
      date_updated: complaint.date ?? null,
      raw: complaint,
    });
  }

  // ROADMAP-22 — договори. company_id через awardIdToCompanyId (див. коментар
  // вище), не з самого contract.suppliers (часто відсутнє).
  const contracts = raw.contracts ?? [];
  for (const contract of contracts) {
    if (!contract?.id) continue;
    await supabase.from("contracts").upsert({
      id: contract.id,
      tender_id: raw.id,
      contract_number: contract.contractID ?? null,
      status: contract.status ?? null,
      award_id: contract.awardID ?? null,
      company_id: contract.awardID ? awardIdToCompanyId.get(contract.awardID) ?? null : null,
      amount: contract.value?.amount ?? null,
      currency: contract.value?.currency ?? null,
      title: contract.title ?? null,
      date_signed: contract.dateSigned ?? contract.date ?? null,
      raw: contract,
    });
  }

  // Позиції закупівлі (items) — лише легкі структуровані поля (CPV/
  // кількість/одиниці/дата й регіон поставки), БЕЗ документів чи бінарних
  // даних. delete+insert на кожен reprocessing, щоб не плодити дублі при
  // повторній обробці того самого тендеру (backfill ідемпотентний).
  const items = raw.items ?? [];
  if (items.length > 0) {
    await supabase.from("tender_items").delete().eq("tender_id", raw.id);
    await supabase.from("tender_items").insert(
      items.map((item: any) => ({
        tender_id: raw.id,
        cpv_code: item.classification?.id,
        description: item.description,
        quantity: item.quantity,
        unit: item.unit?.name,
        delivery_date: item.deliveryDate?.endDate ?? null,
        delivery_region: item.deliveryAddress?.region,
      }))
    );
  }

  // Документи тендеру — ЛИШЕ метадані (url/назва/тип/дата публікації).
  // Вміст файлів свідомо НЕ завантажуємо й не зберігаємо тут — це вже
  // робить lib/prozorro.ts + tender_document_text_cache НАЖИВО, і лише
  // для тендерів, які реально відкрив платний користувач (не для всіх
  // 80k+ тендерів одразу, саме це переповнило базу минулого разу).
  const documents = raw.documents ?? [];
  if (documents.length > 0) {
    await supabase.from("tender_documents").delete().eq("tender_id", raw.id);
    await supabase.from("tender_documents").insert(
      documents.map((doc: any) => ({
        tender_id: raw.id,
        document_type: doc.documentType,
        title: doc.title,
        url: doc.url,
        date_published: doc.datePublished ?? null,
      }))
    );
  }

  // Питання/відповіді — автор часто учасник-постачальник (не замовник),
  // теж потенційний контакт для аутріча, тому зберігаємо окремо.
  const questions = raw.questions ?? [];
  if (questions.length > 0) {
    await supabase.from("tender_questions").delete().eq("tender_id", raw.id);
    await supabase.from("tender_questions").insert(
      questions.map((q: any) => ({
        tender_id: raw.id,
        author_name: q.author?.name,
        title: q.title,
        description: q.description,
        answer: q.answer,
        date_asked: q.date ?? null,
        date_answered: q.dateAnswered ?? null,
      }))
    );
  }
}

async function main() {
  console.log(
    SYNC_DESCENDING
      ? `Старт backfill-синхронізації Prozorro (від сьогодні углиб історії)${SYNC_MAX_TENDERS ? `, ліміт ${SYNC_MAX_TENDERS} тендерів` : ""}...`
      : "Старт синхронізації Prozorro..."
  );

  // Кеш замовників/компаній на весь прогін (не між прогонами) — див.
  // коментар біля upsertCompany/upsertBuyer, 2026-09-21.
  const buyerCache = new Map<string, string>();
  const companyCache = new Map<string, string>();

  let offset: string | null;
  if (process.env.SYNC_FROM_NOW === "true") {
    // Offset у Prozorro API — це unix-час на початку рядка. Ставимо "зараз",
    // щоб пропустити всю стару історію і тягнути тільки свіжі тендери далі.
    //
    // БАГ, який тут був: нижче в циклі offset зберігається в sync_state
    // ЛИШЕ після непорожньої сторінки (`if (!list.data.length) break;` —
    // до збереження дійти не встигає). У момент переставлення на "зараз"
    // перша ж сторінка майже завжди порожня (нічого не встигло
    // опублікуватись за цю саму секунду) — тому SYNC_FROM_NOW рахував
    // новий offset, але він ЖОДНОГО РАЗУ не потрапляв у базу, і наступний
    // (уже звичайний, без SYNC_FROM_NOW) запуск знову читав старий
    // offset і продовжував повзти з 2015-2016 років. Зберігаємо одразу,
    // без очікування першої непорожньої сторінки.
    offset = Math.floor(Date.now() / 1000).toString();
    await saveOffset(offset);
    console.log(`SYNC_FROM_NOW: стартуємо з поточного моменту (offset=${offset}), пропускаючи стару історію.`);
  } else {
    offset = await getLastOffset();
  }

  let totalProcessed = 0;

  // Жорстка вимога користувача: перед bulk backfill'ом (SYNC_MAX_TENDERS
  // заданий) перевірити вільне місце на базі ще ДО старту, а не тільки
  // під час — щоб не зробити жодного зайвого запису, якщо вже й так тісно.
  if (SYNC_MAX_TENDERS) {
    const okay = await checkStorageHeadroom();
    if (!okay) {
      console.error("Backfill не почато: недостатньо вільного місця на базі (див. попередження вище).");
      return;
    }
  }

  // Звичайний (cron) режим: обмежуємо кількість сторінок за один запуск —
  // cron викликає це регулярно, немає сенсу тягнути всю історію за один
  // прохід. У backfill-режимі (SYNC_MAX_TENDERS заданий) сторінки не
  // обмежуємо — зупиняємось за кількістю оброблених тендерів нижче в циклі.
  const MAX_PAGES_PER_RUN = SYNC_MAX_TENDERS ? Number.POSITIVE_INFINITY : 20;

  for (let page = 0; page < MAX_PAGES_PER_RUN; page++) {
    if (SYNC_MAX_TENDERS && totalProcessed >= SYNC_MAX_TENDERS) break;
    if (storageExhausted) break;

    const list = await fetchTenderList(offset);
    if (!list.data.length) break;

    for (const item of list.data) {
      if (SYNC_MAX_TENDERS && totalProcessed >= SYNC_MAX_TENDERS) break;
      if (storageExhausted) break;

      const details = await fetchTenderDetails(item.id);
      if (details) {
        // Запис у Supabase теж може впасти на транзиентній мережевій помилці
        // (сам fetchWithRetry покриває лише виклики ДО Prozorro). 3 спроби,
        // а якщо і після них не вдалось — пропускаємо ЦЕЙ тендер і йдемо
        // далі, а не валимо весь багатогодинний backfill через один запис.
        for (let attempt = 1; attempt <= 3; attempt++) {
          try {
            await processTender(details, buyerCache, companyCache);
            totalProcessed++;
            if (totalProcessed % 500 === 0) console.log(`...оброблено ${totalProcessed} тендерів`);
            // Перевіряємо вільне місце кожні 1000 записів під час backfill —
            // не на кожен тендер (зайве навантаження на rpc), але достатньо
            // часто, щоб зупинитись ДО того, як вільного місця стане менше
            // вимоги 15-20%, а не вже ПІСЛЯ.
            if (SYNC_MAX_TENDERS && totalProcessed % 1000 === 0) await checkStorageHeadroom();
            break;
          } catch (err) {
            if (attempt === 3) {
              console.warn(`Пропускаю тендер ${item.id} після 3 невдалих спроб запису:`, (err as Error).message ?? err);
            } else {
              await sleep(500 * 2 ** (attempt - 1));
            }
          }
        }
      }
      if (SYNC_DESCENDING) await sleep(120); // не спамити публічний API під час великого одноразового backfill
    }

    if (storageExhausted) break;

    if (!list.next_page?.offset) break;
    offset = list.next_page.offset;
    await saveOffset(offset);
  }

  console.log(`Синхронізацію завершено. Оброблено тендерів: ${totalProcessed}`);
}

// Не використовує sync_state — офсет для кожного місяця обчислюється
// наново з дати (unix-час), нема що "продовжувати" між запусками так само,
// як у звичайному backfill. Перезапуск просто пройде ті самі місяці ще
// раз — upsert'и ідемпotentні, зайві дублікати не створяться.
async function runHistoricalSample() {
  console.log(
    `Історичний зразок: по ~${HISTORICAL_SAMPLE_PER_MONTH} тендерів з кожного з останніх ${HISTORICAL_MONTHS} місяців (для графіків динаміки цін)...`
  );

  const now = new Date();
  let grandTotal = 0;
  const buyerCache = new Map<string, string>();
  const companyCache = new Map<string, string>();

  for (let m = 1; m <= HISTORICAL_MONTHS; m++) {
    const target = new Date(now.getFullYear(), now.getMonth() - m, 15); // середина місяця, m місяців тому
    let offset: string | null = Math.floor(target.getTime() / 1000).toString();
    let monthProcessed = 0;

    console.log(`\n— ${target.toISOString().slice(0, 7)}...`);

    while (monthProcessed < HISTORICAL_SAMPLE_PER_MONTH) {
      const list = await fetchTenderList(offset);
      if (!list.data.length) break;

      for (const item of list.data) {
        if (monthProcessed >= HISTORICAL_SAMPLE_PER_MONTH) break;

        const details = await fetchTenderDetails(item.id);
        if (details) {
          for (let attempt = 1; attempt <= 3; attempt++) {
            try {
              await processTender(details, buyerCache, companyCache);
              monthProcessed++;
              grandTotal++;
              break;
            } catch (err) {
              if (attempt === 3) {
                console.warn(`Пропускаю тендер ${item.id}:`, (err as Error).message ?? err);
              } else {
                await sleep(500 * 2 ** (attempt - 1));
              }
            }
          }
        }
        await sleep(120);
      }

      if (!list.next_page?.offset) break;
      offset = list.next_page.offset;
    }

    console.log(`  Оброблено за місяць: ${monthProcessed}`);
  }

  console.log(`\nІсторичний зразок завершено. Оброблено всього: ${grandTotal}`);
}

// Офсет зберігається в sync_state після кожної сторінки, тому перезапуск
// main() безпечний — просто продовжує з того ж місця. Для backfill
// (SYNC_MAX_TENDERS заданий, розрахований на непильнований нічний прогін)
// перезапускаємо автоматично на будь-якій необробленій помилці замість
// того, щоб один мережевий збій зупиняв усе на годинники наперед.
const MAX_RESTARTS = SYNC_MAX_TENDERS || SYNC_HISTORICAL_SAMPLE ? 20 : 0;

async function runWithAutoRestart() {
  for (let attempt = 0; attempt <= MAX_RESTARTS; attempt++) {
    try {
      if (SYNC_HISTORICAL_SAMPLE) await runHistoricalSample();
      else await main();
      return;
    } catch (err) {
      console.error("Помилка синхронізації:", err);
      if (attempt === MAX_RESTARTS) {
        process.exit(1);
      }
      console.warn(`Перезапуск (спроба ${attempt + 2}/${MAX_RESTARTS + 1}) через 5с...`);
      await sleep(5000);
    }
  }
}

runWithAutoRestart();
