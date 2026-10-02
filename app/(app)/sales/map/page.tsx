"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

// maplibre-gl@6.x (2026-09-30, оновлено через критичну XSS-вразливість) —
// воркер шукає свій сусідній модуль через import.meta.url, який не
// резолвиться через Next.js-бандлер ("Worker failed to load", знайдено
// живим тестом карти — кластери лотів взагалі не малювались, хоча build
// і tsc проходили чисто). Файли лежать у public/maplibre/ (копіюються
// автоматично через postinstall, scripts/copy-maplibre-worker.js).
if (typeof window !== "undefined") {
  maplibregl.setWorkerUrl("/maplibre/maplibre-gl-worker.mjs");
}
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";

const GREEN = "#1F7A4D";
// Темна тема карти (2026-09-25, запит користувача: "давай повернемося до
// такої кольорової теми" — референс: темно-синя/чорна карта з блідо-
// блакитними будівлями). MUTED/LINE — ті самі ролі (другорядний текст,
// тонка рамка), лише інвертовані під темний фон; GREEN лишається як був
// (бренд-колір продукту, не залежить від теми карти).
const MUTED = "#9AA2AE";
const LINE = "rgba(255,255,255,0.14)";
const TEXT_LIGHT = "#F2F4F7";

// "Скляні" панелі поверх карти — злегка прозорі, з розмиттям фону під
// ними (карта трохи проглядається), але текст лишається чітким завдяки
// самому розмиттю (воно згладжує все, що під панеллю, замість того щоб
// просто послабити контраст). WebkitBackdropFilter — той самий ефект у
// Safari, де backdropFilter сам собою (без вендор-префіксу) не працює.
const GLASS_BG = "rgba(23,26,33,0.82)";
const GLASS_BLUR = { backdropFilter: "blur(14px)", WebkitBackdropFilter: "blur(14px)" } as const;

// Позиція камери й обраний лот зберігаються в sessionStorage, а не в
// React-стані — коли користувач переходить на /sales/[id] і тисне
// "Назад до карти", ця сторінка карти монтується заново з нуля (це
// звичайний перехід між сторінками Next.js, DOM-контейнер карти новий,
// тож новий інстанс maplibregl.Map все одно потрібен). Без збереженого
// стану камера завжди стартувала б з дефолтного виду всієї України —
// саме це й було проблемою "назад до карти не туди, де я був".
// sessionStorage (не localStorage) навмисно: стан актуальний лише в
// межах цієї сесії вкладки, старий не повинен "просвічувати" через дні.
const MAP_VIEW_KEY = "salesMapView";
const MAP_SELECTED_KEY = "salesMapSelectedId";

type SavedMapView = { center: [number, number]; zoom: number; pitch: number; bearing: number };

function loadSavedMapView(): SavedMapView | null {
  try {
    const raw = sessionStorage.getItem(MAP_VIEW_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      Array.isArray(parsed?.center) &&
      parsed.center.length === 2 &&
      typeof parsed.zoom === "number" &&
      typeof parsed.pitch === "number" &&
      typeof parsed.bearing === "number"
    ) {
      return parsed as SavedMapView;
    }
  } catch {
    // sessionStorage недоступний (приватний режим тощо) — просто дефолтний вид
  }
  return null;
}

function saveMapView(map: maplibregl.Map) {
  try {
    const c = map.getCenter();
    const view: SavedMapView = { center: [c.lng, c.lat], zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
    sessionStorage.setItem(MAP_VIEW_KEY, JSON.stringify(view));
  } catch {
    // ігноруємо — це лише зручність, не критичний функціонал
  }
}

// Обрані категорії легенди — та сама ідея, що й MAP_VIEW_KEY: щоб фільтр
// не скидався до "усі увімкнено" щоразу, коли користувач повертається з
// деталей лота на карту (за проханням користувача 2026-09-18).
const MAP_FILTERS_KEY = "salesMapFilters";
const ALL_CATEGORY_KEYS: CategoryKey[] = ["sale", "lease", "land_rental", "privatization", "other"];

function loadSavedFilters(): Set<CategoryKey> {
  try {
    const raw = sessionStorage.getItem(MAP_FILTERS_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr) && arr.length > 0) return new Set(arr.filter((k) => ALL_CATEGORY_KEYS.includes(k)));
    }
  } catch {
    // sessionStorage недоступний — просто дефолтні (усі увімкнені)
  }
  return new Set(ALL_CATEGORY_KEYS);
}

// "Лише дійсні" — за замовчуванням УВІМКНЕНО (за проханням користувача
// 2026-09-18: "щоб людина не передивлялась старі вже зіграні лоти"), тому
// дефолт саме true, а не false, як у категорій легенди вище.
const MAP_ACTIVE_ONLY_KEY = "salesMapActiveOnly";

function loadSavedActiveOnly(): boolean {
  try {
    const raw = sessionStorage.getItem(MAP_ACTIVE_ONLY_KEY);
    if (raw !== null) return raw === "true";
  } catch {
    // sessionStorage недоступний — дефолт нижче
  }
  return true;
}

type MapLot = {
  id: string;
  title: string;
  selling_method: string | null;
  value_amount: number | null;
  currency: string | null;
  region: string | null;
  locality: string | null;
  street_address: string | null;
  lat: number;
  lng: number;
  status: string | null;
  item_type: string | null;
};

// Ключ групування лотів "за тією самою точною адресою" — рівність lat/lng
// з повною точністю double, без округлення. Перевірено на реальних даних
// (2026-09-26): 1168 таких груп (6041 лотів сумарно, макс. 197 в одній) —
// той самий об'єкт/адреса регулярно перевиставляється на торги повторно
// (нова спроба після невдалого аукціону) чи один продавець виставляє
// одразу кілька лотів під одним записом ЄДРПОУ+адресою.
function coordKey(lot: { lat: number; lng: number }): string {
  return `${lot.lat},${lot.lng}`;
}

// Переважна більшість архіву Prozorro.Продажі — давно завершені/скасовані/
// невдалі торги (unsuccessful — 26К+ рядків проти лише сотень дійсних на
// 2026-09-18), і саме вони спантеличували користувача на карті ("це вже
// закінчилось у 2019?"). "Дійсний" = статус починається з "active" —
// торги ще приймають заявки/на кваліфікації/очікують оскарження, а не
// вже зіграний (complete/cancelled/unsuccessful).
function isLotActive(status: string | null): boolean {
  return (status ?? "").startsWith("active");
}

// Реальних варіантів selling_method значно більше за перші 4 виявлені
// (legacySmallPrivatization-*, legacyRailwayCargo-*, legacySubsoil-* тощо,
// 14 різних на 2026-09-18) — точний словник їх не покриє, тому за
// підрядком, як і classify() для кольору.
function methodLabel(m: string | null): string {
  if (!m) return "—";
  if (/privatization/i.test(m)) return "Приватизація";
  if (/landrental/i.test(m)) return "Оренда землі";
  if (/lease/i.test(m)) return "Оренда майна";
  if (/railwaycargo/i.test(m)) return "Залізничні вантажі";
  if (/subsoil/i.test(m)) return "Надра";
  if (/sell/i.test(m)) return "Продаж майна";
  return m.replace(/^legacy/i, "").replace(/-.*/, "").replace(/([a-z])([A-Z])/g, "$1 $2").trim() || m;
}

// Категорії лотів для легенди й кольорового кодування маркерів — за
// підрядком у selling_method, щоб охоплювати всі варіанти методу
// (dutch/english аукціон — це той самий тип активу, різний лише формат
// торгів) без жорсткого списку, який доведеться постійно оновлювати.
type CategoryKey = "sale" | "lease" | "land_rental" | "privatization" | "other";
const CATEGORIES: { key: CategoryKey; label: string; color: string; match: (m: string) => boolean }[] = [
  { key: "privatization", label: "Приватизація", color: "#8E44AD", match: (m) => /privatization/i.test(m) },
  { key: "land_rental", label: "Оренда землі", color: "#0E8FA6", match: (m) => /landrental/i.test(m) },
  { key: "lease", label: "Оренда майна", color: "#D98E04", match: (m) => /lease/i.test(m) },
  { key: "sale", label: "Продаж майна", color: GREEN, match: (m) => /sell/i.test(m) },
];

function classify(method: string | null): { key: CategoryKey; label: string; color: string } {
  const m = method ?? "";
  const hit = CATEGORIES.find((c) => c.match(m));
  return hit ?? { key: "other", label: "Інше", color: MUTED };
}

// Рухоме майно (машини, металобрухт, оренда вагонів тощо) у
// Prozorro.Продажі геокодується на адресу ПРОДАВЦЯ, а не самого майна —
// підсвітка на карті показує будівлю продавця, не місце, де реально
// стоїть авто чи лежить брухт. Запит користувача (2026-09-26): "зроби
// окремо попередження або інший колір... щоб не було до нас питань шо в
// нас не коректна інформація". Евристика за назвою лота — item_type у
// базі майже завжди порожній (перевірено), покладатись нема на що, крім
// ключових слів у заголовку. Не претендує на 100% точність, ловить
// найпоширеніші випадки.
// Було "#9C7A3C" (брунатний) — зливався з "Оренда майна" (#D98E04,
// теж жовто-брунатний відтінок), користувач не міг відрізнити на карті
// (2026-09-26). Рожевий — єдиний відтінок, якого нема серед CATEGORIES
// (фіолетовий/бірюзовий/жовтогарячий/зелений), тож не плутається з жодною
// категорією одразу.
const MOVABLE_PROPERTY_COLOR = "#D6336C";
function isMovableProperty(title: string | null): boolean {
  const t = title ?? "";
  return /транспортний засіб|автомобіль|легков[ий]{1,2}\s+авто|вантаж(ний|івка)|причіп|напівпричіп|трактор|екскаватор|брухт|металобрухт|вагон[ії]?в?\b|рухом(ого|ий)\s+складу?|локомотив|цистерн[аи]/i.test(
    t
  );
}

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

// Мінімальний зум, з якого базова карта взагалі малює будівлі (шар
// "building" стилю Liberty — minzoom 13/14) — нижче навіть не намагаємось
// шукати, там просто нічого немає в рендері.
const BUILDING_HIGHLIGHT_MIN_ZOOM = 14;

// На малому масштабі, поки будівлі ще не рендеряться, кружечки-кластери
// з числом — єдиний спосіб показати "тут багато лотів". Але щойно з'являються
// самі кольорові будівлі (той самий поріг, z14+) — кружечки з цифрами стають
// зайвим шумом поверх них (за проханням користувача 2026-09-18, зі скрінів
// видно, як цифри плутаються з підсвіченими будинками). Ховаємо один,
// показуємо інший — а не накладаємо обидва одночасно.
function updateClusterVisibility(map: maplibregl.Map) {
  const visible = map.getZoom() < BUILDING_HIGHLIGHT_MIN_ZOOM ? "visible" : "none";
  if (map.getLayer("clusters")) map.setLayoutProperty("clusters", "visibility", visible);
  if (map.getLayer("cluster-count")) map.setLayoutProperty("cluster-count", "visibility", visible);
}

// Точка всередині кільця полігону (ray casting, even-odd rule).
function pointInRing(pt: [number, number], ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersects = yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

// Знаходить і повертає ЛИШЕ той один Polygon (з можливого MultiPolygon),
// куди реально потрапляє точка — а НЕ всю геометрію будівлі. Виміряно
// емпірично на 50 випадкових лотах Києва (headless-браузер, 2026-09-26,
// продовження розслідування "лоти по нулям"): 81% будівель у центрі
// Києва в OSM — MultiPolygon з 11+ розʼєднаних корпусів (не рідкісний
// виняток на кшталт лікарняного кампусу, а норма щільної забудови).
// Попередній фікс (ліміт на кількість корпусів) через це відсікав 90%
// легітимних збігів. Правильне рішення — не обмежувати кількість
// корпусів, а малювати ТІЛЬКИ той один корпус, де точка лота, хай навіть
// їх у будівлі 49 (запит користувача: "за точною адресою без включення
// корпусів").
function findContainingPolygon(pt: [number, number], geometry: any): [number, number][][] | null {
  const polygons: [number, number][][][] =
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
  for (const rings of polygons) {
    if (rings.length === 0) continue;
    if (!pointInRing(pt, rings[0])) continue;
    const inHole = rings.slice(1).some((hole) => pointInRing(pt, hole));
    if (!inHole) return rings;
  }
  return null;
}

// Прямокутник, що охоплює ВСЮ геометрію будівлі (усі корпуси разом) — щоб
// відсіювати явно "не туди" будівлі 4 порівняннями чисел замість повного
// ray-casting по кожному з до 49 корпусів (запит користувача 2026-09-26:
// "довго рендериться карта"). applyBuildingHighlights раніше для КОЖНОГО
// лота перебирав УСІ будівлі кадру й для кожної викликав findContainingPolygon
// (в гіршому випадку — ray-casting по всіх корпусах, поки не знайде збіг
// чи не вичерпає список) — O(лоти × будівлі × вершини). Більшість тих пар
// "лот, будівля" геометрично навіть близько одна від одної не лежать,
// тож дешева bbox-перевірка перед дорогим тестом відсікає їх майже
// миттєво.
function bboxOfGeometry(geometry: any): [number, number, number, number] {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const polygons: [number, number][][][] =
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.type === "MultiPolygon" ? geometry.coordinates : [];
  for (const rings of polygons) {
    for (const ring of rings) {
      for (const [x, y] of ring) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return [minX, minY, maxX, maxY];
}

// Знаходить будівлю базової карти під кожним видимим (некластеризованим)
// маркером і перефарбовує саме її в колір категорії лота. Оренда землі
// (land_rental) пропускається — під точкою на "порожній" землі найчастіше
// або нема будівлі взагалі, або трапляється чужа сусідня, а точних меж
// ділянки в базовій карті нема, щоб намалювати периметр чесно.
//
// ВАЖЛИВО: зіставлення йде за геометрією (lng/lat point-in-polygon), а НЕ
// через queryRenderedFeatures у координатах екрана під точкою — той підхід
// ламається під нахилом (pitch): екранний піксель точки на рівні землі
// часто "закритий" сусідньою вищою будівлею в перспективі, і хіт-тест
// повертає ЧУЖУ (найближчу до камери) будівлю замість тієї, що насправді
// під координатами лота — саме так з'являлась крива "діагональна смуга
// через вулицю" замість реального силуету. Геометричний тест у lng/lat
// не залежить від кута камери.
//
// ВАЖЛИВО #2: підсвічену будівлю НЕ малюємо ПОВЕРХ оригінальної сірої —
// оригінал ховаємо через setFilter (виключаємо за стабільним vector-tile
// feature.id, це реальні OSM way id, перевірено — існують і не змінюються
// між кадрами). Два fill-extrusion шари в майже тих самих координатах
// інакше борються за z-buffer (z-fighting) — саме це виглядало як
// смугастий/вицвілий колір і мерехтіння при панорамуванні.
//
// Викликається на кожен "idle" карти (не один раз по таймеру!) — тайли
// шару будівель довантажуються асинхронно й непередбачувано довго, тож
// потрібен повторний запит щоразу, як рендер справді "усівся". lastKeyRef
// тримає СТАБІЛЬНІ building.id (не координати геометрії — ті самі можуть
// злегка відрізнятись між сусідніми фрагментами тайлу під час довантаження,
// що само по собі провокувало зайві перерахунки й мерехтіння) — щоб не
// викликати setData()/setFilter() знову з тим самим результатом.
type VisibleLot = { id: string; lng: number; lat: number; color: string; category: CategoryKey; itemType: string | null };

// ВАЖЛИВО (2026-09-18, знайдено через детальні скріни користувача):
// раніше джерелом лотів для підсвітки був queryRenderedFeatures по шару
// "unclustered-point" — тобто підсвітка залежала від того, чи supercluster
// ВЖЕ вважає конкретну точку "нерозкластеризованою" на поточному зумі.
// Але той самий zoom, на якому вже видно окремі 3D-будівлі (z14+), і той
// zoom, на якому конкретна категорія (особливо менш численна — оренда
// майна, 818 проти 1260 продажу) розпадається на окремі точки в
// supercluster — це ДВА РІЗНИХ незалежних пороги. Звідси й ефект "зелені
// підсвічуються на ширшому масштабі, а оранжеві — ні, треба клікнути
// кластер": кластеризація точок і видимість будівель ніяк не пов'язані.
// Фікс: підсвітка тепер рахується НАПРЯМУ з даних лотів (lotsRef, уже
// відфільтрованих за категоріями), а не з рендер-стану кластерного шару —
// якщо будівлю вже видно на карті (z14+) і під нею є лот з увімкненої
// категорії, вона підсвічується, незалежно від того, чи її пін зараз
// "у кластері", чи ні.
// ФІКС (2026-09-26, знайдено користувачем: "іноді зелені будівлі
// перекрашуються в оранжевий", потім пряме запитання "може потрібен
// глибокий рефакторинг щоб такого не було"): попередня версія рахувала
// на КОЖЕН виклик і намагалась відрізнити "реальну зміну" від "миттєвого
// проміжного стану під час довантаження тайлів" підрахунком однакових
// результатів поспіль — але три незалежні тригери (idle/безпечний
// інтервал/зміна фільтрів) писали в той самий буфер, тож завжди
// лишався ненульовий шанс випадкового збігу на поганому кадрі.
//
// Правильний фікс — прибрати саму гонитву, а не вгадувати постфактум:
// 1) applyBuildingHighlights більше НЕ намагається вгадати "справжній"
//    результат по повторюваності — вона довіряє єдиному явному сигналу
//    від MapLibre, isSourceLoaded(), і просто НЕ рахує нічого, поки
//    тайли векторної підложки ще довантажуються (замість малювати
//    можливо неповний проміжний результат і сподіватись на повторне
//    підтвердження).
// 2) Усі три тригери більше НЕ викликають підрахунок напряму — вони йдуть
//    через scheduleHighlightRefresh() (debounce нижче), тому одночасні/
//    близькі виклики схлопуються в ОДИН реальний прохід, а не змагаються
//    за спільний mutable-буфер.
function applyBuildingHighlights(map: maplibregl.Map, lastKeyRef: { current: string }, lotsRef: { current: VisibleLot[] }) {
  const source = map.getSource("highlighted-buildings") as maplibregl.GeoJSONSource | undefined;
  if (!source) return;

  function clear() {
    if (lastKeyRef.current === "") return;
    lastKeyRef.current = "";
    source!.setData({ type: "FeatureCollection", features: [] });
    map.setFilter("building", null);
    map.setFilter("building-3d", null);
    map.setFilter("unclustered-point", ["!", ["has", "point_count"]]);
  }

  if (map.getZoom() < BUILDING_HIGHLIGHT_MIN_ZOOM) {
    clear();
    return;
  }

  // Тайли підкладки (звідки й береться "building-query") ще довантажуються
  // — виходимо БЕЗ жодної зміни (ні clear, ні перемальовка): попередній
  // коректний стан лишається на екрані, а наступний тригер (idle після
  // завершення завантаження, чи безпечний інтервал) підхопить, коли дані
  // справді будуть повні.
  if (!map.isSourceLoaded("openmaptiles")) return;

  // Дешевий попередній фільтр за рамкою видимої області — щоб не гоняти
  // point-in-polygon по тисячах лотів по всій базі на кожен idle, лише по
  // тих, що реально можуть бути в кадрі. Невеликий запас (0.002° ≈ 200м),
  // щоб не губити лоти рівно на межі кадру.
  const b = map.getBounds();
  const pad = 0.002;
  const west = b.getWest() - pad, east = b.getEast() + pad;
  const south = b.getSouth() - pad, north = b.getNorth() + pad;
  // item_type-фільтр прибрано раніше (2026-09-26) — поле майже не
  // заповнене для активних лотів (11 з 13 мали item_type=null), фільтр по
  // ньому вимикав підсвітку майже повністю. Ліміт на кількість корпусів
  // теж прибрано (нижче) — замінено точковим вирізанням одного корпусу
  // через findContainingPolygon, що вирішує ту саму проблему без побічних
  // втрат (81% будівель Києва — мультиполігони, ліміт відсікав 90%
  // легітимних збігів).
  const candidates = lotsRef.current.filter(
    (l) => l.category !== "land_rental" && l.lng >= west && l.lng <= east && l.lat >= south && l.lat <= north
  );

  if (candidates.length === 0) {
    clear();
    return;
  }

  // Геометрія — з окремого незалежного "building-query" (не з видимих
  // "building"/"building-3d", які самі ж і фільтруємо нижче — інакше
  // цикл, див. коментар при створенні шару). Увесь видимий кадр одразу
  // (без точки) — один запит замість одного на кожен лот.
  const buildings = map.queryRenderedFeatures(undefined, { layers: ["building-query"] });
  // bbox — один раз на будівлю за виклик (не на кожен лот), див. коментар
  // біля bboxOfGeometry. Без стабільного id підсвітити безпечно все одно
  // не можемо (нижче), тож одразу відсіюємо такі — не рахуємо bbox дарма.
  const buildingsWithBox = buildings
    .filter((b) => b.id != null)
    .map((b) => ({ b, box: bboxOfGeometry(b.geometry) }));

  // Один будинок може мати кілька лотів РІЗНИХ категорій одночасно
  // (кілька приміщень на продаж І оренду в тій самій держустанові — реальний
  // випадок, знайдено на Хрещатику, 36: 6 лотів "продаж" + 2 "оренда" в
  // однієї адреси). Одна заливка — один колір, тож обираємо не перший-
  // трапився (це майже завжди "продаж", бо таких лотів системно більше —
  // саме тому оранжева "оренда" й "губилась"), а рідкісну категорію:
  // приватизація > оренда майна > продаж > інше.
  const CATEGORY_PRIORITY: Record<string, number> = { privatization: 3, lease: 2, sale: 1, other: 0 };

  // Ключ — не building.id, а КОНКРЕТНИЙ корпус (building.id + перша точка
  // того самого полігону) — інакше два різні лоти в двох різних корпусах
  // ОДНІЄЇ мультиполігональної будівлі (реальний випадок: 81% будівель у
  // центрі Києва, перевірено headless-браузером) конкурували б за один
  // ключ, і показувався б лише один з них замість обох.
  const byCorpus = new Map<string, { lot: VisibleLot; buildingId: string | number; polygon: [number, number][][]; height: number; base: number; priority: number }>();
  // Усі лоти, чия будівля/корпус ЗНАЙШЛИСЬ — не лише "переможець" пріоритету
  // вище. Кілька лотів (напр. той самий об'єкт перевиставлявся на торги
  // кілька разів) можуть впасти в один і той самий корпус: колір корпусу
  // отримує лише один з них, але кружечок-маркер треба сховати у ВСІХ —
  // інакше програвший маркер лишається висіти на вже перефарбованій
  // будівлі поруч (саме це користувач бачив на скріні 2026-09-26: білий
  // кружечок на вершині кольорової будівлі — не той самий лот, що виграв
  // колір, а сусідній "програвший" на тій самій адресі).
  const matchedLotIds: string[] = [];

  for (const lot of candidates) {
    const coords: [number, number] = [lot.lng, lot.lat];
    let matchedBuilding: any = null;
    let matchedPolygon: [number, number][][] | null = null;
    for (const { b, box } of buildingsWithBox) {
      if (coords[0] < box[0] || coords[0] > box[2] || coords[1] < box[1] || coords[1] > box[3]) continue;
      const poly = findContainingPolygon(coords, b.geometry);
      if (poly) {
        matchedBuilding = b;
        matchedPolygon = poly;
        break;
      }
    }
    if (!matchedBuilding || matchedBuilding.id == null || !matchedPolygon) continue; // без стабільного id ховати оригінал безпечно не можемо

    matchedLotIds.push(lot.id);
    const corpusKey = `${matchedBuilding.id}:${matchedPolygon[0][0][0].toFixed(6)},${matchedPolygon[0][0][1].toFixed(6)}`;
    const priority = CATEGORY_PRIORITY[lot.category] ?? 0;
    const existing = byCorpus.get(corpusKey);
    if (!existing || priority > existing.priority) {
      byCorpus.set(corpusKey, {
        lot,
        buildingId: matchedBuilding.id,
        polygon: matchedPolygon,
        height: matchedBuilding.properties?.render_height ?? 8,
        base: matchedBuilding.properties?.render_min_height ?? 0,
        priority,
      });
    }
  }

  if (byCorpus.size === 0) {
    clear();
    return;
  }

  // Ховаємо від оригінального сірого рендеру ЦІЛУ будівлю (не лише
  // підсвічений корпус) — vector-тайл не дає адресуватись до окремого
  // кільця мультиполігону через setFilter, лише через building.id.
  // Тому інші, непідсвічені корпуси тієї самої будівлі теж зникають з
  // сірого шару (компроміс: краще невидимі, ніж помилково пофарбовані
  // чужим кольором чи миготять через z-fighting).
  const buildingIds = [...new Set([...byCorpus.values()].map((v) => v.buildingId))];
  // matchedLotIds теж входить у ключ — інакше "програвший" лот на тій самій
  // адресі міг би зникнути з candidates/зʼявитись знову (напр. під час
  // довантаження сторінок лотів) без зміни жодного корпусу-переможця, і
  // filter на unclustered-point лишався б застарілим.
  const newKey =
    [...byCorpus.entries()].map(([k, v]) => k + ":" + v.lot.color).sort().join("|") +
    "||" +
    [...matchedLotIds].sort().join(",");
  if (newKey === lastKeyRef.current) return;
  lastKeyRef.current = newKey;

  const highlighted = [...byCorpus.values()].map(({ lot, polygon, height, base }) => ({
    type: "Feature" as const,
    properties: {
      id: lot.id,
      color: lot.color,
      height,
      base,
    },
    geometry: { type: "Polygon" as const, coordinates: polygon },
  }));

  source.setData({ type: "FeatureCollection", features: highlighted });
  const hideFilter: any = ["!", ["in", ["id"], ["literal", buildingIds]]];
  map.setFilter("building", hideFilter);
  map.setFilter("building-3d", hideFilter);

  // Кружечок-маркер лота ховаємо для ВСІХ лотів, під якими знайшлась
  // будівля — не лише для "переможця" пріоритету, що отримав колір
  // корпусу. Кілька лотів на тій самій точній адресі (той самий об'єкт
  // перевиставлявся на торги повторно) інакше лишали б маркер
  // "програвшого" лота висіти прямо на вже перефарбованій будівлі
  // сусіда — саме це користувач бачив на скріні 2026-09-26 (білий
  // кружечок на вершині кольорової будівлі, що не зникав після
  // попереднього фіксу, бо той ховав маркер лише в лота-переможця).
  // Лоти БЕЗ жодної знайденої будівлі під точкою (земля, чи тайл ще не
  // довантажився) лишаються кружечком — інакше зникали б з карти взагалі.
  map.setFilter("unclustered-point", [
    "all",
    ["!", ["has", "point_count"]],
    ["!", ["in", ["get", "id"], ["literal", matchedLotIds]]],
  ]);
}

// Спільний debounce для ВСІХ трьох тригерів підсвітки (idle, безпечний
// інтервал, зміна фільтрів легенди) — замість того, щоб кожен окремо й
// одночасно писав/читав спільний mutable-буфер (стара "підтвердження N
// разів" логіка вище), тепер кожен виклик просто скидає й перезапускає
// ОДИН спільний таймер. Реально відпрацьовує лише останній виклик у межах
// вікна — паралельної гонитви за ту саму пам'ять більше немає в принципі,
// а не лише "менш ймовірна".
function scheduleHighlightRefresh(
  map: maplibregl.Map,
  lastKeyRef: { current: string },
  lotsRef: { current: VisibleLot[] },
  debounceRef: { current: ReturnType<typeof setTimeout> | null }
) {
  if (debounceRef.current) clearTimeout(debounceRef.current);
  debounceRef.current = setTimeout(() => {
    debounceRef.current = null;
    applyBuildingHighlights(map, lastKeyRef, lotsRef);
  }, 250);
}

// Темна тема базового стилю "liberty" (2026-09-26, запит користувача:
// "давай повернемося до такої кольорової теми" — темно-синя/чорна карта
// з блідими будівлями). Проходить усі шари стилю ЗА ТИПОМ/source-layer, а
// не хардкодить кожен із 111 layer id окремо — OpenFreeMap міг би злегка
// змінити список колись, а логіка "вода синя/будівлі сірі/дороги світліші
// за фон" лишиться правильною. Викликається ОДРАЗУ на "load", ДО того як
// нижче додаються власні шари (кластери, підсвічені будівлі) — тому їх
// не зачіпає.
function applyDarkMapTheme(map: maplibregl.Map) {
  // Трохи світліше, ніж перша версія (запит користувача, 2026-09-26:
  // "зроби чуть світліше але не сильно") — той самий підхід, кожен тон
  // піднято на невеликий крок, без зміни самої логіки/структури.
  const DARK_BG = "#171A21";
  const DARK_WATER = "#12202E";
  const DARK_GREEN = "#1B2A22";
  const DARK_NEUTRAL = "#20242D";
  const DARK_BUILDING = "#333947";
  const DARK_BUILDING_3D = "#3C4356";
  const ROAD_MINOR = "#383F4D";
  const ROAD_MAJOR = "#4E5B72";
  const ROAD_CASING = "#20242D";
  const BOUNDARY = "#454C5B";
  const WATERWAY_LINE = "#233F55";
  const LABEL_TEXT = "#CDD3DC";
  const LABEL_HALO = "#171A21";

  for (const layer of map.getStyle().layers ?? []) {
    const sourceLayer = (layer as any)["source-layer"] as string | undefined;
    try {
      switch (layer.type) {
        case "background":
          map.setPaintProperty(layer.id, "background-color", DARK_BG);
          break;
        case "raster":
          // "natural_earth" — світлий рельєф усієї Землі на дуже низькому
          // зумі, під картою немає сенсу тримати темну тему видимою.
          map.setPaintProperty(layer.id, "raster-opacity", 0);
          break;
        case "fill": {
          let color = DARK_NEUTRAL;
          if (sourceLayer === "water") color = DARK_WATER;
          else if (sourceLayer === "building") color = DARK_BUILDING;
          else if (sourceLayer === "park" || sourceLayer === "landcover") color = DARK_GREEN;
          map.setPaintProperty(layer.id, "fill-color", color);
          break;
        }
        case "fill-extrusion":
          map.setPaintProperty(layer.id, "fill-extrusion-color", DARK_BUILDING_3D);
          break;
        case "line": {
          let color = ROAD_MINOR;
          if (sourceLayer === "boundary") color = BOUNDARY;
          else if (sourceLayer === "waterway") color = WATERWAY_LINE;
          else if (sourceLayer === "park") color = DARK_GREEN;
          else if (sourceLayer === "transportation") {
            color =
              layer.id.includes("casing") || layer.id.startsWith("tunnel")
                ? ROAD_CASING
                : layer.id.includes("motorway") || layer.id.includes("trunk_primary")
                  ? ROAD_MAJOR
                  : ROAD_MINOR;
          }
          map.setPaintProperty(layer.id, "line-color", color);
          break;
        }
        case "symbol":
          map.setPaintProperty(layer.id, "text-color", LABEL_TEXT);
          map.setPaintProperty(layer.id, "text-halo-color", LABEL_HALO);
          break;
      }
    } catch {
      // Не кожен шар підтримує кожну властивість (напр. fill з
      // fill-pattern замість fill-color) — пропускаємо мовчки, решта тем
      // все одно застосується.
    }
  }
}

export default function SalesMapPage() {
  const mapContainer = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const highlightKeyRef = useRef("");
  const highlightDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const visibleLotsRef = useRef<VisibleLot[]>([]);
  const safetyNetRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const restoredSelectionRef = useRef(false);
  const [mapReady, setMapReady] = useState(false);
  const [lots, setLots] = useState<MapLot[]>([]);
  const [selected, setSelected] = useState<MapLot | null>(null);
  const [loading, setLoading] = useState(true);
  const [totalGeocoded, setTotalGeocoded] = useState(0);
  const [totalLots, setTotalLots] = useState(0);
  const [activeKeys, setActiveKeys] = useState<Set<CategoryKey>>(loadSavedFilters);
  const [activeOnly, setActiveOnly] = useState<boolean>(loadSavedActiveOnly);
  const [is3D, setIs3D] = useState(true);
  const [currentZoom, setCurrentZoom] = useState(5.3);

  // Пошук за адресою — окрема лупа вгорі карти, розгортається в поле
  // вводу лише за кліком (за проханням користувача 2026-09-18: щоб поле
  // не займало місце на карті, поки не потрібне). Nominatim — той самий
  // геокодер, що й у scripts/geocode-sale-lots.ts, тут напряму з браузера,
  // без власного сервера — типовий обсяг запитів (людина шукає вручну)
  // спокійно вкладається в публічний ліміт use-policy.
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<{ display_name: string; lat: string; lon: string }[]>([]);
  const [searching, setSearching] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Згортання віджетів — за тим самим проханням: кожна плаваюча панель
  // (інфо-блок, легенда) має вміти згортатись до маленького заголовка,
  // щоб не перекривати карту на маленьких екранах чи коли заважає.
  // Інфо-панель ("Список лотів") за замовчуванням ЗГОРНУТА (2026-09-18,
  // за проханням користувача) — на відміну від легенди, вона не несе
  // інтерактивних елементів (фільтрів), тому весь час розгорнута лише
  // заважає карті.
  const [infoCollapsed, setInfoCollapsed] = useState(true);
  const [legendCollapsed, setLegendCollapsed] = useState(false);

  // Зберігаємо обрані категорії легенди на кожну зміну — щоб фільтр не
  // скидався при поверненні з деталей лота на карту.
  useEffect(() => {
    try {
      sessionStorage.setItem(MAP_FILTERS_KEY, JSON.stringify([...activeKeys]));
    } catch {
      // ігноруємо
    }
  }, [activeKeys]);

  useEffect(() => {
    try {
      sessionStorage.setItem(MAP_ACTIVE_ONLY_KEY, String(activeOnly));
    } catch {
      // ігноруємо
    }
  }, [activeOnly]);

  useEffect(() => {
    if (searchOpen) searchInputRef.current?.focus();
  }, [searchOpen]);

  useEffect(() => {
    if (!searchOpen || searchQuery.trim().length < 3) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const handle = setTimeout(() => {
      fetch(
        `https://nominatim.openstreetmap.org/search?format=json&countrycodes=ua&accept-language=uk&limit=6&q=${encodeURIComponent(searchQuery)}`
      )
        .then((r) => r.json())
        .then((data) => setSearchResults(Array.isArray(data) ? data : []))
        .catch(() => setSearchResults([]))
        .finally(() => setSearching(false));
    }, 450);
    return () => clearTimeout(handle);
  }, [searchQuery, searchOpen]);

  function selectSearchResult(r: { lat: string; lon: string; display_name: string }) {
    const map = mapRef.current;
    if (!map) return;
    track("sales_map_search_select");
    map.flyTo({ center: [parseFloat(r.lon), parseFloat(r.lat)], zoom: 16, pitch: is3D ? 55 : 0, duration: 1300 });
    setSearchResults([]);
    setSearchQuery(r.display_name);
  }

  function closeSearch() {
    setSearchOpen(false);
    setSearchQuery("");
    setSearchResults([]);
  }

  useEffect(() => {
    track("sales_map_view");

    // Supabase/PostgREST сам обмежує будь-який запит 1000 рядків незалежно
    // від .limit() (те саме, що зловили в скрипті геокодування) — тому
    // .limit(3000) насправді мовчки віддавав лише перші 1000 БЕЗ сортування,
    // тобто довільну (не гарантовано випадкову, а просто якусь) підмножину.
    // Коли гео­кодованих лотів побільшало за 1000 — цілі райони на карті
    // просто не потрапляли у вибірку. Фікс — реальна пагінація сторінками
    // по 1000, поки не отримаємо все. MAX_LOTS — запобіжник від зависання
    // браузера, якщо гео­кодованих колись стане справді багато.
    const PAGE = 1000;
    const MAX_LOTS = 20000;

    // ПРОГРЕСИВНЕ завантаження (2026-09-26, запит користувача: "3 хвилини
    // порожній екран — недопустимо, користувач піде"). Раніше setLots
    // викликався ОДИН раз, лише після того, як ВСІ сторінки (тепер 8-10+,
    // геокодування щогодини додає більше) довантажились — карта й легенда
    // виглядали порожніми/зламаними весь цей час. Тепер кожна щойно
    // прийшла сторінка одразу йде в setLots — карта заповнюється хвилями
    // замість чекати на все одразу.
    async function loadAllGeocodedLots(onBatch: (rowsSoFar: MapLot[]) => void): Promise<MapLot[]> {
      const all: MapLot[] = [];
      for (let from = 0; from < MAX_LOTS; from += PAGE) {
        const { data, error } = await supabase
          .from("sale_lots")
          .select("id, title, selling_method, value_amount, currency, region, locality, street_address, lat, lng, status, item_type")
          .not("lat", "is", null)
          .not("lng", "is", null)
          .order("id")
          .range(from, from + PAGE - 1);
        if (error) {
          console.error("Помилка завантаження лотів для карти:", error);
          break;
        }
        const rows = (data ?? []) as MapLot[];
        all.push(...rows);
        if (rows.length > 0) onBatch(all.slice());
        if (!data || data.length < PAGE) break; // остання сторінка
      }
      return all;
    }

    // Лічильники (загальна к-сть/гео-кодовано) — окремо й одразу, не чекають
    // на самі лоти, щоб інфо-панель показала реальні числа зразу.
    Promise.all([
      supabase.from("sale_lots").select("id", { count: "estimated", head: true }),
      supabase.from("sale_lots").select("id", { count: "estimated", head: true }).not("lat", "is", null),
    ]).then(([totalRes, geocodedTotalRes]) => {
      setTotalLots(totalRes.count ?? 0);
      setTotalGeocoded(geocodedTotalRes.count ?? 0);
    });

    loadAllGeocodedLots((rowsSoFar) => {
      setLots(rowsSoFar);
      setLoading(false); // ховаємо "Завантажую..." вже після ПЕРШОЇ пачки
    }).then((allLots) => {
      setTotalGeocoded((prev) => Math.max(prev, allLots.length));
    });
  }, []);

  // Скільки лотів кожної категорії — для легенди (лічильники + чекбокси).
  // Рахуємо з урахуванням "Лише дійсні", щоб цифри збігались з тим, що
  // реально видно на карті, а не з повним архівом.
  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryKey, number> = { sale: 0, lease: 0, land_rental: 0, privatization: 0, other: 0 };
    for (const lot of lots) {
      if (activeOnly && !isLotActive(lot.status)) continue;
      counts[classify(lot.selling_method).key]++;
    }
    return counts;
  }, [lots, activeOnly]);

  // Групування "кілька лотів за тією самою точною адресою" — за ВСІМА
  // лотами (lots, без фільтрів легенди), а не лише видимими зараз: сам
  // факт "тут уже було N угод" не залежить від того, яку категорію
  // користувач зараз показує/ховає. Запит користувача (2026-09-26):
  // "потрібно вказувати відразу що там є збіг за кількома параметрами...
  // і можна було відкрити даний список... перевірити всі лоти за даною
  // адресою і зробити якісь дії".
  const addressGroups = useMemo(() => {
    const map = new Map<string, MapLot[]>();
    for (const lot of lots) {
      const key = coordKey(lot);
      const arr = map.get(key);
      if (arr) arr.push(lot);
      else map.set(key, [lot]);
    }
    return map;
  }, [lots]);

  const filteredFeatures = useMemo(
    () =>
      lots
        .filter((lot) => activeKeys.has(classify(lot.selling_method).key))
        .filter((lot) => !activeOnly || isLotActive(lot.status))
        .map((lot) => ({
          type: "Feature" as const,
          properties: {
            id: lot.id,
            // Рухоме майно — окремий колір і на маркері, і на будівлі (нижче,
            // через visibleLotsRef), незалежно від категорії продажу.
            color: isMovableProperty(lot.title) ? MOVABLE_PROPERTY_COLOR : classify(lot.selling_method).color,
            category: classify(lot.selling_method).key,
            itemType: lot.item_type,
            // Скільки всього лотів (у всіх категоріях/статусах) сидить на
            // цій самій точній адресі — для бейджа "×N" на маркері/будівлі.
            groupSize: addressGroups.get(coordKey(lot))?.length ?? 1,
          },
          geometry: { type: "Point" as const, coordinates: [lot.lng, lot.lat] },
        })),
    [lots, activeKeys, activeOnly, addressGroups]
  );

  // Ініціалізація карти — один раз, щойно з'явились перші лоти.
  useEffect(() => {
    if (!mapContainer.current || mapRef.current || lots.length === 0) return;

    // Якщо є збережена позиція камери (повернення з деталей лота) —
    // стартуємо з неї, а не з дефолтного виду всієї України.
    const savedView = loadSavedMapView();

    const map = new maplibregl.Map({
      container: mapContainer.current,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: savedView?.center ?? [31.1656, 48.3794], // географічний центр України
      zoom: savedView?.zoom ?? 5.3,
      pitch: savedView?.pitch ?? 45,
      bearing: savedView?.bearing ?? -8,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    // "bottom-right" (не "top-right") — верхній правий кут уже зайнятий
    // нашими власними кнопками (легенда "Тип лота", перемикач 2D/3D),
    // рідний контрол зуму/компаса накладався просто на них (запит
    // користувача, 2026-09-26: "кнопка 3д закриває інші кнопки справа вгорі").
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");

    map.on("load", () => {
      applyDarkMapTheme(map);

      map.addSource("lots", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
        cluster: true,
        // Було 45 (тісніше за дефолт supercluster, 50) — на загальному
        // вигляді країни (стартовий zoom 5.3) сусідні райони/міста
        // одного регіону лишались ОКРЕМИМИ кружечками, що торкаються чи
        // накладаються одне на одне (запит користувача 2026-09-26,
        // скрін: кружечки закривають всю карту, важко побачити самі
        // області). Радіус — у пікселях екрана, той самий на кожному
        // зумі, тому на малому масштабі (де на екран влазить уся країна)
        // 80px об'єднує сусідні кластери одного регіону в один, а на
        // більшому зумі (ближче до міста) той самий радіус — вже набагато
        // менша частка видимої області, тож кластери там природно
        // розпадаються на менші й точніші. clusterMaxZoom нижче лишається
        // тим самим порогом переходу на будівлі.
        clusterRadius: 80,
        // = BUILDING_HIGHLIGHT_MIN_ZOOM - 1 навмисно: кластерні кружечки з
        // числом ховаються саме з того зуму, де вже рендеряться будівлі
        // (updateClusterVisibility нижче) — без цього деякі лоти (передусім
        // ті, що впритул одне до одного за координатами) лишались би
        // всередині кластера, який більше не малюється, тобто зникали б з
        // карти взагалі. За замовчуванням у supercluster clusterMaxZoom=16,
        // тобто зазвичай пізніше, ніж потрібно тут.
        clusterMaxZoom: BUILDING_HIGHLIGHT_MIN_ZOOM - 1,
      });

      map.addLayer({
        id: "clusters",
        type: "circle",
        source: "lots",
        filter: ["has", "point_count"],
        paint: {
          "circle-color": GREEN,
          // Додано крок на 500+ (16→22→28→34) — після збільшення
          // clusterRadius об'єднані кластери можуть мати на порядок
          // більше лотів (сотні-тисячі), і без окремого кроку "60" і
          // "1100" виглядали б однаково великими кружечками.
          "circle-radius": ["step", ["get", "point_count"], 16, 10, 22, 50, 28, 500, 34],
          "circle-opacity": 0.85,
          "circle-stroke-width": 2,
          "circle-stroke-color": "#fff",
        },
      });
      map.addLayer({
        id: "cluster-count",
        type: "symbol",
        source: "lots",
        filter: ["has", "point_count"],
        layout: {
          "text-field": "{point_count_abbreviated}",
          "text-size": 13,
          "text-font": ["Noto Sans Bold"],
          // Без цього цифра в кластері мовчки програє "бій за місце"
          // навколишнім підписам вулиць/POI-іконок (їх тут дуже багато в
          // центрі) і просто не рендериться — виглядає як "порожній
          // кружечок" чи випадково зникаючі числа. Це не декоративний
          // підпис, а ключова інформація, тож завжди показуємо.
          "text-allow-overlap": true,
          "text-ignore-placement": true,
        },
        paint: { "text-color": "#fff" },
      });
      map.addLayer({
        id: "unclustered-point",
        type: "circle",
        source: "lots",
        filter: ["!", ["has", "point_count"]],
        paint: {
          "circle-color": ["get", "color"],
          "circle-radius": 7,
          "circle-stroke-width": 2,
          "circle-stroke-color": "#fff",
        },
      });

      // "×N" — одразу видимий сигнал "тут кілька лотів за тією самою
      // адресою" (запит користувача 2026-09-26: "потрібно вказувати
      // відразу що там є збіг за декілкьома параметрами"), не лише після
      // кліку. Читає groupSize напряму з того самого джерела "lots" —
      // працює однаково і для звичайного кружечка, і для вже перефарбованої
      // будівлі (кружечок під нею ховається окремим фільтром, але саме
      // точкове джерело для symbol-шару лишається на місці).
      map.addLayer({
        id: "lot-group-badge",
        type: "symbol",
        source: "lots",
        filter: ["all", ["!", ["has", "point_count"]], [">", ["get", "groupSize"], 1]],
        layout: {
          "text-field": ["concat", "×", ["get", "groupSize"]],
          "text-size": 11,
          "text-font": ["Noto Sans Bold"],
          "text-offset": [0, -1.5],
          "text-anchor": "bottom",
          "text-allow-overlap": true,
          "text-ignore-placement": true,
        },
        paint: {
          "text-color": "#fff",
          "text-halo-color": "#1C1B1A",
          "text-halo-width": 1.4,
        },
      });

      // Підсвітка конкретних будівель кольором категорії лота — реальні
      // силуети будинків з векторних тайлів базової карти (шар "building"),
      // не наші дані, тому працюємо лише з тим, що під точкою вже
      // намальовано: знаходимо будівлю під координатами лота й перефарбовуємо
      // саме її. Земельні ділянки (оренда землі) так підсвітити не можна —
      // кадастрових меж (точних периметрів) у базовій карті просто нема,
      // лишається кружечок-маркер. Шари вставлені одразу над "building"/
      // "building-3d" базової стилетеки, щоб лишитись під підписами.
      //
      // "building-query" — невидимий (opacity 0) дублікат шару "building",
      // БЕЗ жодного filter, використовується ЛИШЕ для queryRenderedFeatures.
      // Якщо шукати геометрію будівлі через сам видимий "building"/
      // "building-3d", а потім ховати підсвічені id з НЬОГО Ж ЧЕРЕЗ setFilter
      // — на наступному кадрі ця сама будівля вже не рендериться, отже й не
      // знаходиться повторним запитом, підсвітка знімається, оригінал знову
      // видно → знову знаходиться → знову ховається → нескінченне мерехтіння.
      // Окремий незалежний шар розриває цей цикл.
      map.addLayer({
        id: "building-query",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "building",
        minzoom: 14,
        paint: { "fill-opacity": 0 },
      });

      map.addSource("highlighted-buildings", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer(
        {
          id: "highlighted-buildings-fill",
          type: "fill",
          source: "highlighted-buildings",
          paint: { "fill-color": ["get", "color"], "fill-opacity": 0.75, "fill-outline-color": "#fff" },
        },
        // Той самий принцип, що й у highlighted-buildings-3d нижче — над
        // базовими будівлями карти, під маркерами/кластерами.
        "clusters"
      );
      map.addLayer(
        {
          id: "highlighted-buildings-3d",
          type: "fill-extrusion",
          source: "highlighted-buildings",
          paint: {
            "fill-extrusion-color": ["get", "color"],
            "fill-extrusion-height": ["get", "height"],
            "fill-extrusion-base": ["get", "base"],
            "fill-extrusion-opacity": 0.9,
          },
        },
        // ВАЖЛИВО: без beforeId цей шар додається В САМИЙ ВЕРХ усього стеку —
        // вище навіть кластерних кружечків і цифр у них. При нахилі камери
        // висока підсвічена (3D-екструдована) будівля тоді може ВІЗУАЛЬНО
        // перекривати маркер/цифру кластера поруч, навіть якщо вони на
        // карті в різних місцях — просто в проєкції екрана збіглись.
        // Знайдено на скріні користувача 2026-09-18: кластер біля готелю
        // "Хрещатик" був повністю без цифри саме з цієї причини. "clusters"
        // — перший наш шар у стеку (додано на самому початку), тож
        // вставляємо прямо перед ним — над базовими будівлями карти,
        // під усіма маркерами/кластерами/попапами.
        "clusters"
      );

      map.on("click", "clusters", (e) => {
        const features = map.queryRenderedFeatures(e.point, { layers: ["clusters"] });
        const clusterId = features[0]?.properties?.cluster_id;
        const source = map.getSource("lots") as maplibregl.GeoJSONSource;
        source.getClusterExpansionZoom(clusterId).then((zoom) => {
          map.easeTo({ center: (features[0].geometry as any).coordinates, zoom });
        });
      });

      map.on("mouseenter", "clusters", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "clusters", () => (map.getCanvas().style.cursor = ""));
      // Курсор-pointer/клік для unclustered-point і підсвічених будівель —
      // у консолідованому ефекті нижче (там же, де і lookup лота за id).

      // Підсвітка будівель — ПОВЕРНУТО (2026-09-26) після знайденої й
      // виправленої причини: headless-браузером (Playwright, поза
      // застосунком) відтворено точний випадок користувача — одна
      // вантажівка, продана лікарнею (рухоме майно, геокодоване на
      // адресу ПРОДАВЦЯ, не самого майна), матчилась на ОДНУ будівлю в
      // OSM, яка виявилась багатокорпусним кампусом лікарні — звідси
      // "десятки зелених будинків" з одного лота. Фікс: candidates вище
      // тепер вимагає itemType==="realEstate" (рухоме майно повністю
      // виключено з підсвітки будівель, лишається лише як маркер-крапка),
      // плюс страховка на розмір geometry (>3 розʼєднаних полігонів —
      // пропускаємо). "idle" (не once!) фактично означає "карта щойно
      // домалювала все, що мала" — через scheduleHighlightRefresh (debounce).
      map.on("idle", () => scheduleHighlightRefresh(map, highlightKeyRef, visibleLotsRef, highlightDebounceRef));
      map.on("zoomend", () => {
        setCurrentZoom(map.getZoom());
        updateClusterVisibility(map);
      });
      // Зберігаємо позицію камери після КОЖНОГО панорамування/зуму/повороту
      // (не лише перед переходом на деталі лота) — так вона завжди актуальна,
      // яким би шляхом користувач не пішов на іншу сторінку (клік по лоту,
      // перехід через навбар тощо).
      map.on("moveend", () => saveMapView(map));
      updateClusterVisibility(map);

      // Запобіжник: "idle" теоретично може спрацювати ДО того, як тайли
      // реально довантажились — isSourceLoaded()-перевірка всередині
      // applyBuildingHighlights коректно нічого не робить, поки не готово,
      // цей інтервал просто дає їй ще один шанс спрацювати згодом.
      safetyNetRef.current = setInterval(() => scheduleHighlightRefresh(map, highlightKeyRef, visibleLotsRef, highlightDebounceRef), 1500);

      setMapReady(true);
      setCurrentZoom(map.getZoom());
    });

    return () => {
      if (safetyNetRef.current) clearInterval(safetyNetRef.current);
      if (highlightDebounceRef.current) clearTimeout(highlightDebounceRef.current);
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lots.length > 0]);

  // Клік по точці (і по підсвіченій будівлі — те саме properties.id) —
  // окремий ефект, бо йому потрібен актуальний список lots (замикання з
  // ефекту ініціалізації карти інакше "застигло" б на порожньому масиві).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const handler = (e: maplibregl.MapLayerMouseEvent) => {
      const id = e.features?.[0]?.properties?.id;
      const lot = lots.find((l) => l.id === id);
      if (!lot) return;
      // Захист поруч із самим показом попапу, а не лише неявно через
      // upstream-фільтрацію в filteredFeatures/visibleLotsRef — `lots` тут
      // повний невідфільтрований список, тож без цієї перевірки клік міг
      // би показати лот, що вже не проходить поточні фільтри легенди.
      const passesFilter = activeKeys.has(classify(lot.selling_method).key) && (!activeOnly || isLotActive(lot.status));
      if (passesFilter) setSelected(lot);
    };
    const clickLayers = ["unclustered-point", "highlighted-buildings-fill", "highlighted-buildings-3d"];
    const setPointer = () => (map.getCanvas().style.cursor = "pointer");
    const unsetPointer = () => (map.getCanvas().style.cursor = "");
    for (const layer of clickLayers) {
      map.on("click", layer, handler);
      map.on("mouseenter", layer, setPointer);
      map.on("mouseleave", layer, unsetPointer);
    }
    return () => {
      for (const layer of clickLayers) {
        map.off("click", layer, handler);
        map.off("mouseenter", layer, setPointer);
        map.off("mouseleave", layer, unsetPointer);
      }
    };
  }, [lots, mapReady, activeKeys, activeOnly]);

  // Повернення з деталей лота (кнопка "Назад до карти") відновлює не лише
  // позицію камери, а й той самий попап лота, що був відкритий — один раз,
  // щойно дані лотів завантажені; restoredSelectionRef захищає від
  // повторного відкриття попапу, якщо користувач сам його закриє.
  //
  // ФІКС (2026-09-26, знайдено користувачем скріншотом: "оранжеві
  // будиночки підсвічуються, але інфа за ними якась застаріла") —
  // `lots` тут ЗАВЖДИ повний невідфільтрований список (сам фільтр — лише
  // в похідному filteredFeatures/visibleLotsRef, `lots` не перезаписується).
  // Тобто пошук за savedId міг знайти лот, що вже не проходить поточні
  // фільтри (не "дійсний" чи категорія вимкнена в легенді) — той самий
  // лот, з якого користувач щойно повернувся з деталей ще ДО того, як він
  // сам увімкнув "Лише дійсні"/зняв категорію. Попап тоді показував
  // реальні, але вже нерелевантні (застарілі щодо поточних фільтрів) дані
  // лота, який на самій карті вже не мав би підсвічуватись і бути
  // клікабельним узагалі — звідси відчуття "не той будиночок/застаріле".
  useEffect(() => {
    if (restoredSelectionRef.current || lots.length === 0) return;
    restoredSelectionRef.current = true;
    try {
      const savedId = sessionStorage.getItem(MAP_SELECTED_KEY);
      if (!savedId) return;
      sessionStorage.removeItem(MAP_SELECTED_KEY);
      const lot = lots.find((l) => l.id === savedId);
      if (!lot) return;
      const passesFilter = activeKeys.has(classify(lot.selling_method).key) && (!activeOnly || isLotActive(lot.status));
      if (passesFilter) setSelected(lot);
    } catch {
      // ігноруємо
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lots]);

  // Дані джерела — перебудовуються при зміні активних категорій легенди.
  // visibleLotsRef лишається (потрібен для click-хендлера/фільтрів), а
  // виклик підсвітки будівель прибрано — див. коментар у "load" вище
  // (2026-09-26, тимчасово вимкнено через видиму невідповідність кольору).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const source = map.getSource("lots") as maplibregl.GeoJSONSource | undefined;
    source?.setData({ type: "FeatureCollection", features: filteredFeatures });
    visibleLotsRef.current = filteredFeatures.map((f) => ({
      id: f.properties.id,
      lng: f.geometry.coordinates[0],
      lat: f.geometry.coordinates[1],
      color: f.properties.color,
      category: f.properties.category,
      itemType: f.properties.itemType,
    }));
    scheduleHighlightRefresh(map, highlightKeyRef, visibleLotsRef, highlightDebounceRef);
  }, [filteredFeatures, mapReady]);

  // На вузькому екрані (мобільний) інфо-панель і легенда розгорнуті
  // одночасно вже не влазять поруч (перевірено Playwright-тестом на
  // 320-375px, 2026-09-26) — розгортання однієї згортає іншу. На
  // десктопі місця вистачає для обох одразу, тому перевірка через
  // matchMedia лише в момент кліку (не окремий реактивний стан
  // isMobile — нема потреби ре-рендерити все дерево через це).
  function isNarrowViewport() {
    return typeof window !== "undefined" && window.matchMedia("(max-width: 640px)").matches;
  }
  function toggleInfoCollapsed() {
    setInfoCollapsed((v) => {
      const next = !v;
      if (!next && isNarrowViewport()) setLegendCollapsed(true);
      return next;
    });
  }
  function toggleLegendCollapsed() {
    setLegendCollapsed((v) => {
      const next = !v;
      if (!next && isNarrowViewport()) setInfoCollapsed(true);
      return next;
    });
  }

  function toggleCategory(key: CategoryKey) {
    setActiveKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggle3D() {
    const map = mapRef.current;
    if (!map) return;
    const next = !is3D;
    setIs3D(next);
    map.easeTo({ pitch: next ? 55 : 0, bearing: next ? -8 : 0, duration: 600 });
  }

  // overscrollBehavior:"none" — на мобільному Safari/Chrome дотик, що
  // трохи виходить за межі полотна карти під час панорамування/пінч-зуму
  // (звичайна річ на весь екран без запасу), інакше "проривається" і
  // гойдає/скролить сторінку/body під картою (rubber-band ефект) —
  // відомий і задокументований конфлікт fullscreen-canvas-карт із
  // нативним скролом сторінки, а не вигаданий. Сама підтримка жестів
  // (пінч-зум, обертання, двопальцевий нахил) у MapLibre увімкнена за
  // замовчуванням і нічим у коді не вимкнена — перевірено конфігурацію
  // `new maplibregl.Map(...)` нижче, жодних dragRotate:false/
  // touchZoomRotate:false тощо там нема.
  return (
    <div style={{ position: "relative", height: "calc(100vh - 65px)", color: TEXT_LIGHT, overscrollBehavior: "none" }}>
      <div
        className="map-info-panel"
        style={{
          position: "absolute",
          top: 16,
          left: 16,
          zIndex: 5,
          background: GLASS_BG,
          ...GLASS_BLUR,
          border: `1px solid ${LINE}`,
          borderRadius: 14,
          padding: infoCollapsed ? "10px 14px" : "12px 18px",
          boxShadow: "0 8px 24px rgba(0,0,0,0.1)",
          maxWidth: 280,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Link href="/sales" style={{ color: MUTED, fontSize: 12.5 }}>
            ←<span className="map-panel-label"> Список лотів</span>
          </Link>
          <button
            onClick={toggleInfoCollapsed}
            title={infoCollapsed ? "Розгорнути" : "Згорнути"}
            style={{ marginLeft: "auto", background: "none", border: "none", color: MUTED, cursor: "pointer", fontSize: 13, lineHeight: 1, padding: 2 }}
          >
            {infoCollapsed ? "▾" : "▴"}
          </button>
        </div>
        {!infoCollapsed && (
          <>
            <div style={{ fontWeight: 600, fontSize: 14, marginTop: 6 }}>Карта аукціонів</div>
            <div style={{ color: MUTED, fontSize: 12, marginTop: 2 }}>
              {loading ? "Завантаження…" : `${totalGeocoded.toLocaleString("uk-UA")} з ${totalLots.toLocaleString("uk-UA")} лотів на карті`}
            </div>
            {!loading && totalGeocoded < totalLots && (
              <div style={{ color: MUTED, fontSize: 11, marginTop: 4, lineHeight: 1.4 }}>
                Решта ще геокодується — карта поповнюється поступово.
              </div>
            )}
          </>
        )}
      </div>

      {/* Пошук за адресою — лише лупа, поле вводу розгортається за кліком */}
      <div className="map-search-wrap" style={{ position: "absolute", top: 16, left: "50%", transform: "translateX(-50%)", zIndex: 7 }}>
        {!searchOpen ? (
          <button
            className="map-search-btn"
            onClick={() => setSearchOpen(true)}
            title="Пошук за адресою"
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              border: `1px solid ${LINE}`,
              background: GLASS_BG,
              ...GLASS_BLUR,
              boxShadow: "0 8px 24px rgba(0,0,0,0.1)",
              fontSize: 15,
              cursor: "pointer",
            }}
          >
            🔍
          </button>
        ) : (
          <div
            className="map-search-box"
            style={{
              background: GLASS_BG,
              ...GLASS_BLUR,
              border: `1px solid ${LINE}`,
              borderRadius: 14,
              boxShadow: "0 8px 24px rgba(0,0,0,0.1)",
              padding: 8,
              width: 320,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 14, paddingLeft: 4 }}>🔍</span>
              <input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Escape") closeSearch(); }}
                placeholder="Місто, район, вулиця…"
                // color не був заданий явно — без нього мобільний Safari
                // рендерить текст інпута системним чорним, а не успадковує
                // світлий колір з навколишнього темного скла (запит
                // користувача 2026-09-26: "наче чорним по чорному пише").
                // caretColor — щоб і сам курсор не губився так само.
                style={{ flex: 1, border: "none", outline: "none", background: "transparent", fontSize: 13.5, padding: "6px 0", color: TEXT_LIGHT, caretColor: TEXT_LIGHT }}
              />
              <button
                onClick={closeSearch}
                title="Закрити пошук"
                style={{ background: "none", border: "none", color: MUTED, cursor: "pointer", fontSize: 15, padding: 4 }}
              >
                ✕
              </button>
            </div>
            {searching && <div style={{ fontSize: 12, color: MUTED, padding: "4px 4px 2px" }}>Пошук…</div>}
            {!searching && searchResults.length === 0 && searchQuery.trim().length >= 3 && (
              <div style={{ fontSize: 12, color: MUTED, padding: "4px 4px 2px" }}>Нічого не знайдено</div>
            )}
            {searchResults.length > 0 && (
              <div style={{ marginTop: 6, borderTop: `1px solid ${LINE}`, maxHeight: 240, overflowY: "auto" }}>
                {searchResults.map((r, i) => (
                  <div
                    key={i}
                    onClick={() => selectSearchResult(r)}
                    style={{
                      padding: "9px 4px",
                      fontSize: 12.5,
                      lineHeight: 1.4,
                      cursor: "pointer",
                      borderBottom: i < searchResults.length - 1 ? `1px solid ${LINE}` : "none",
                    }}
                  >
                    {r.display_name}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Легенда з категоріями — клік по пункту вмикає/вимикає категорію на карті */}
      <div
        className="map-legend-panel"
        style={{
          position: "absolute",
          top: 16,
          right: 60,
          zIndex: 5,
          background: GLASS_BG,
          ...GLASS_BLUR,
          border: `1px solid ${LINE}`,
          borderRadius: 14,
          padding: legendCollapsed ? "10px 14px" : "12px 16px",
          boxShadow: "0 8px 24px rgba(0,0,0,0.1)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: legendCollapsed ? 0 : 8 }}>
          <div style={{ fontSize: 11, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5 }}>
            Тип лота
          </div>
          {/* Раніше — гола сіра стрілочка без фону/рамки, губилась поруч з
              рештою UI карти (запит користувача, 2026-09-26: "зроби кнопку
              щоб сховати більшою або виднішою"). Тепер — повноцінна кнопка
              з рамкою й фоном, той самий розмір/стиль, що toggle сайдбару
              в AppShell.tsx, для впізнаваності. */}
          <button
            onClick={toggleLegendCollapsed}
            title={legendCollapsed ? "Розгорнути" : "Згорнути"}
            style={{
              marginLeft: "auto",
              background: "rgba(255,255,255,0.08)",
              border: `1px solid ${LINE}`,
              borderRadius: 8,
              width: 28,
              height: 28,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: TEXT_LIGHT,
              cursor: "pointer",
              fontSize: 14,
              lineHeight: 1,
              flexShrink: 0,
            }}
          >
            {legendCollapsed ? "▾" : "▴"}
          </button>
        </div>
        {!legendCollapsed && (
          <>
            {/* "Лише дійсні" — окремо від категорій, бо це фільтр за статусом,
                не за типом майна. За замовчуванням УВІМКНЕНО: переважна
                більшість архіву Prozorro.Продажі — давно зіграні торги
                (2026-09-18, за проханням користувача — щоб не доводилось
                щоразу розбиратись, що якийсь лот насправді закрився ще у
                2019-му). */}
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 13,
                fontWeight: 600,
                padding: "4px 0 10px",
                marginBottom: 8,
                borderBottom: `1px solid ${LINE}`,
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={activeOnly}
                onChange={() => setActiveOnly((v) => !v)}
                style={{ accentColor: GREEN }}
              />
              ✓ Лише дійсні
            </label>
            {[...CATEGORIES, { key: "other" as CategoryKey, label: "Інше", color: MUTED, match: () => false }]
              .sort((a, b) => a.label.localeCompare(b.label, "uk"))
              .map((c) => (
              <label
                key={c.key}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 13,
                  padding: "4px 0",
                  cursor: "pointer",
                  opacity: activeKeys.has(c.key) ? 1 : 0.4,
                }}
              >
                <input
                  type="checkbox"
                  checked={activeKeys.has(c.key)}
                  onChange={() => toggleCategory(c.key)}
                  style={{ accentColor: c.color }}
                />
                <span style={{ width: 10, height: 10, borderRadius: "50%", background: c.color, flexShrink: 0 }} />
                {c.label}
                <span style={{ color: MUTED, marginLeft: "auto", fontSize: 12 }}>{categoryCounts[c.key]}</span>
              </label>
            ))}
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, padding: "4px 0", marginTop: 4, borderTop: `1px solid ${LINE}`, paddingTop: 8 }}>
              <span style={{ width: 10, height: 10, borderRadius: "50%", background: MOVABLE_PROPERTY_COLOR, flexShrink: 0 }} />
              <span style={{ lineHeight: 1.3 }}>Рухоме майно — точка це адреса продавця</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, padding: "4px 0" }}>
              <span style={{ width: 16, textAlign: "center", fontSize: 10.5, fontWeight: 700, color: MUTED, flexShrink: 0 }}>×N</span>
              <span style={{ lineHeight: 1.3 }}>Кілька лотів за тією самою точною адресою — клікни, щоб побачити список</span>
            </div>
            <div style={{ fontSize: 10.5, color: currentZoom < BUILDING_HIGHLIGHT_MIN_ZOOM ? "#E3A542" : MUTED, marginTop: 8, paddingTop: 8, borderTop: `1px solid ${LINE}`, lineHeight: 1.4, maxWidth: 200, fontWeight: currentZoom < BUILDING_HIGHLIGHT_MIN_ZOOM ? 600 : 400 }}>
              {currentZoom < BUILDING_HIGHLIGHT_MIN_ZOOM
                ? "🔍 Забагато лотів для окремих будівель на цьому масштабі — клікни на кружечок-число або наблизь карту (двома пальцями / коліщатком), щоб побачити кольорові будівлі."
                : "Кожна будівля — колір категорії лота. Кластер-число все ще означає \"тут забагато лотів разом\" — клікни на нього, щоб розкрити. Для землі точних меж ділянки нема — лишається кружечок."}
            </div>
          </>
        )}
      </div>

      {/* Перемикач 2D/3D — 3D нахиляє камеру й вмикає об'ємні будівлі базової карти (видно при наближенні на рівень міста) */}
      <button
        className="map-3d-toggle"
        onClick={toggle3D}
        style={{
          position: "absolute",
          top: 16,
          right: 16,
          zIndex: 5,
          width: 36,
          height: 36,
          borderRadius: 10,
          border: `1px solid ${LINE}`,
          background: GLASS_BG,
          ...GLASS_BLUR,
          boxShadow: "0 8px 24px rgba(0,0,0,0.1)",
          fontSize: 11,
          fontWeight: 700,
          color: is3D ? GREEN : TEXT_LIGHT,
          cursor: "pointer",
        }}
        title={is3D ? "Перейти у 2D" : "Перейти у 3D"}
      >
        {is3D ? "3D" : "2D"}
      </button>

      <div ref={mapContainer} style={{ position: "absolute", inset: 0, background: "#171A21", overscrollBehavior: "none" }} />

      {/* Раніше "Завантаження…" був лише текстом у ЗГОРНУТІЙ за замовчуванням
          інфо-панелі — під час першого завантаження (кілька секунд, пагінація
          по 1000 лотів, а гео-кодованих лотів стає щогодини більше) мапа
          просто виглядала порожньою/зламаною, ніхто не бачив, що щось
          вантажиться (знайдено користувачем скріншотом, 2026-09-26: "лоти по
          нулям"). Тепер видимий індикатор прямо на карті. */}
      {loading && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: TEXT_LIGHT,
            fontSize: 14,
            gap: 10,
            background: "#171A21",
          }}
        >
          <span className="dot-pulse" style={{ width: 6, height: 6, borderRadius: "50%", background: GREEN }} />
          Завантажую лоти на карту…
        </div>
      )}

      {selected && (() => {
        const movable = isMovableProperty(selected.title);
        const categoryColor = movable ? MOVABLE_PROPERTY_COLOR : classify(selected.selling_method).color;
        const group = addressGroups.get(coordKey(selected)) ?? [];
        return (
          <div
            className="map-lot-popup"
            style={{
              position: "absolute",
              left: 16,
              bottom: 16,
              zIndex: 6,
              width: 300,
              background: GLASS_BG,
              ...GLASS_BLUR,
              border: `1px solid ${LINE}`,
              borderRadius: 18,
              padding: 18,
              boxShadow: "0 -8px 32px rgba(0,0,0,0.18)",
            }}
          >
            {/* 2026-10-02 (запит користувача: "оранжевий текст розтяни на всю
                довжину картки" → "взагалі зрупуй якось ту картку краще") —
                категорія тепер повноцінний chip на всю ширину картки замість
                тонкого напису з купою порожнього місця поруч із хрестиком;
                хрестик переїхав у той самий рядок справа, не поверх контенту. */}
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
              <div
                style={{
                  flex: 1,
                  fontSize: 11,
                  color: categoryColor,
                  background: `${categoryColor}1F`,
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: 1.1,
                  textAlign: "center",
                  borderRadius: 8,
                  padding: "6px 10px",
                }}
              >
                {methodLabel(selected.selling_method)}
              </div>
              <button
                onClick={() => setSelected(null)}
                title="Закрити"
                style={{
                  flexShrink: 0,
                  width: 26,
                  height: 26,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  background: "rgba(255,255,255,0.08)",
                  border: `1px solid ${LINE}`,
                  borderRadius: 8,
                  color: MUTED,
                  cursor: "pointer",
                  fontSize: 13,
                  lineHeight: 1,
                }}
              >
                ✕
              </button>
            </div>

            <div style={{ fontSize: 14, fontWeight: 600, color: TEXT_LIGHT, marginBottom: 10, lineHeight: 1.4 }}>
              {selected.title.length > 90 ? selected.title.slice(0, 90) + "…" : selected.title}
            </div>

            {movable && (
              <div
                style={{
                  fontSize: 11.5,
                  color: MOVABLE_PROPERTY_COLOR,
                  background: "rgba(214,51,108,0.12)",
                  borderRadius: 8,
                  padding: "6px 10px",
                  marginBottom: 12,
                  lineHeight: 1.4,
                }}
              >
                ⚠️ Рухоме майно — точка на карті це адреса ПРОДАВЦЯ (за
                документами), а не фактичне місцезнаходження майна.
              </div>
            )}

            <div style={{ fontSize: 18, fontWeight: 700, color: GREEN, fontVariantNumeric: "tabular-nums", marginBottom: 2 }}>
              {formatMoney(selected.value_amount, selected.currency)}
            </div>
            <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 14 }}>
              📍 {[selected.locality, selected.region].filter(Boolean).join(", ")}
            </div>

            <div style={{ borderTop: `1px solid ${LINE}`, paddingTop: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              {group.length > 1 && (
                <Link
                  href={`/sales/address?lat=${selected.lat}&lng=${selected.lng}`}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    fontSize: 12.5,
                    color: GREEN,
                    background: "rgba(31,122,77,0.1)",
                    borderRadius: 8,
                    padding: "8px 10px",
                    textDecoration: "none",
                    fontWeight: 600,
                  }}
                >
                  <span>🏢 Разом {group.length} лотів за цією адресою</span>
                  <span>Переглянути всі →</span>
                </Link>
              )}
              <Link
                href={`/sales/${selected.id}`}
                onClick={() => {
                  // Щоб "Назад до карти" на сторінці лота повернув саме на цей
                  // попап, а не тільки на позицію камери (яку moveend і так
                  // зберігає безперервно).
                  try {
                    sessionStorage.setItem(MAP_SELECTED_KEY, selected.id);
                  } catch {
                    // ігноруємо
                  }
                }}
                style={{
                  display: "block",
                  textAlign: "center",
                  padding: "10px 18px",
                  borderRadius: 10,
                  background: GREEN,
                  color: "#fff",
                  fontSize: 13.5,
                  fontWeight: 600,
                  textDecoration: "none",
                }}
              >
                Детальніше →
              </Link>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
