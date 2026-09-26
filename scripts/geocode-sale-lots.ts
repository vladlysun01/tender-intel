/**
 * scripts/geocode-sale-lots.ts
 *
 * Геокодування адрес лотів Prozorro.Продажі для карти (узгоджено з
 * користувачем 2026-09-18: "за адресою виставляти будівлі... і за
 * цією адресою в нас підставляється потрібний будиночок на карті").
 *
 * Nominatim (OpenStreetMap) — безкоштовний, без API-ключа, АЛЕ з
 * жорсткою політикою використання: макс. 1 запит/сек і обов'язковий
 * власний User-Agent, що ідентифікує застосунок (інакше можуть
 * заблокувати IP). Тому окремий скрипт, не частина основного синку —
 * геокодуємо малими пачками, лишаючи lat/lng NULL, поки не
 * доберемось (geocoded_at IS NULL — ще не пробували; якщо спроба була
 * невдалою, теж проставляємо geocoded_at, щоб не бити по тій самій
 * адресі повторно щоразу).
 *
 * Запуск: npx tsx scripts/geocode-sale-lots.ts
 * (типово 50 лотів за прогін — ганяти регулярно, поки не догеокодує все)
 */

import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";

const BATCH_SIZE = process.env.GEOCODE_BATCH_SIZE ? parseInt(process.env.GEOCODE_BATCH_SIZE, 10) : 50;
const USER_AGENT = "TenderIntel/1.0 (https://tender-intel.com; teacher_plan_ai@proton.me)";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { realtime: { transport: ws as any } }
);

async function geocode(address: string): Promise<{ lat: number; lng: number } | null> {
  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=ua&q=${encodeURIComponent(address)}`;
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, "Accept-Language": "uk" } });
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.[0]) {
      return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
    }
    return null;
  } catch (err) {
    console.warn("Геокодування впало:", (err as Error).message);
    return null;
  }
}

async function main() {
  const { data: lots, error } = await supabase
    .from("sale_lots")
    .select("id, region, locality, street_address")
    .is("geocoded_at", null)
    .not("street_address", "is", null)
    .limit(BATCH_SIZE);

  if (error) {
    console.error("Помилка вибірки лотів:", error.message);
    return;
  }
  if (!lots || lots.length === 0) {
    console.log("Усі лоти з адресою вже геокодовані.");
    return;
  }

  console.log(`Геокодую ${lots.length} лотів...`);
  let success = 0;

  for (const lot of lots) {
    // Скорочення ("вул.", "просп.") Nominatim розпізнає значно гірше за
    // повні слова (перевірено емпірично 2026-09-18 — реальні держзаписи
    // адрес часто скорочені). Діапазони/дробові номери будинків ("3-5",
    // "26/28") теж не розуміє — беремо перше число. "Київ"/"м. Київ" —
    // місто зі спеціальним статусом, не частина жодної області; region
    // тоді свідомо пропускаємо, інакше "Київська область" + "Київ" разом
    // плутають геокодер.
    const streetAddress = lot.street_address
      ?.replace(/\bвул\.?\s*/gi, "вулиця ")
      .replace(/\bпровул\.?\s*/gi, "провулок ")
      .replace(/\b(просп\.?|пр-т\.?)\s*/gi, "проспект ")
      .replace(/\bбульв\.?\s*/gi, "бульвар ")
      .replace(/\bпл\.?\s*/gi, "площа ")
      .replace(/(\d+)[-/]\d+/, "$1")
      .trim() ?? null;

    // ДОДАНО 2026-09-18: після переходу на items[].address (реальна
    // адреса об'єкта, не юрадреса продавця — окремий фікс) успішність
    // геокодування впала з ~45% до ~3%. Причина — locality в items[]
    // набагато частіше містить тип населеного пункту як префікс ("смт
    // Маньківка", "с.Хухра") — Nominatim впевнено знаходить "Маньківка",
    // але НЕ "смт Маньківка" (перевірено емпірично на реальному
    // прикладі). Просте прибирання префіксу — велика частина фіксу.
    const locality = lot.locality
      ?.replace(/^\s*(смт\.?|с\.|село|селище\s*(міського\s*типу)?|м\.|місто)\s*/i, "")
      .trim() ?? null;

    const isMajorCity = /^Київ$|^Запоріжжя$|^Одеса$|^Харків$|^Львів$|^Дніпро$/i.test(locality ?? "");
    const parts = [streetAddress, locality, isMajorCity ? null : lot.region, "Україна"].filter(Boolean);
    const address = parts.join(", ");
    const coords = await geocode(address);

    // ВІДКАТ "фолбеку на рівень населеного пункту" (був тут із 2026-09-18
    // до 2026-09-26). Знайдено користувачем на карті ("×197" на одній
    // точці в центрі Києва, і кластер "168" при наближенні майже
    // порожній) — перевірено SQL: 4262 рядки (44% усіх геокодованих)
    // сиділи в "групах" за (lat,lng), де під однією точкою зібрані
    // ДЕСЯТКИ РІЗНИХ реальних вулиць (напр. 198 лотів на 114 різних
    // адресах — усі впали на 50.4500336,30.5241361, це просто
    // Nominatim-точка для запиту "Київ, Україна"). Фолбек малював
    // ілюзію точності (нібито конкретна будівля), а насправді це
    // приблизна точка на рівень міста — гірше за чесний NULL, бо
    // виглядає як справжній збіг і ламає й підсвітку будівель, і
    // "кілька лотів за адресою"-групування. Тепер якщо точна адреса не
    // геокодувалась — лот просто не потрапляє на карту (NULL), чесно.
    await supabase
      .from("sale_lots")
      .update({
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        geocoded_at: new Date().toISOString(),
      })
      .eq("id", lot.id);

    if (coords) success++;
    // Nominatim: не частіше 1 запиту/сек
    await sleep(1100);
  }

  console.log(`Готово. Успішно геокодовано: ${success} з ${lots.length}.`);
}

main().catch((err) => {
  console.error("Помилка геокодування:", err);
  process.exit(1);
});
