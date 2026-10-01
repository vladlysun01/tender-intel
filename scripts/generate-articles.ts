/**
 * scripts/generate-articles.ts
 *
 * "Статейник" — запит користувача 2026-09-20. Свідомо НЕ той підхід, що
 * в сторонньому "скіллі" (16-стадійний конвеєр на 100+ generic-статей/міс,
 * від якого користувач сам відмовився через ризик спаму й Google-санкцій
 * за масовий programmatic AI-контент). Натомість — дата-журналістика на
 * ВЛАСНИХ даних TenderIntel (тендери, ЄДР, реєстр боржників), яких нема
 * в жодного конкурента: 2-3 статті/тиждень, кожна прив'язана до реальних
 * цифр із нашої бази, не вигадана.
 *
 * Чотири генератори (kind='news' — усі часо-залежні, "евергрін"-пояснювалки
 * (kind='article') поки не генеруємо):
 *  - weeklyDigest: тендерний тиждень у цифрах (завжди свіжі дані)
 *  - riskInvestigation: постачальники, що системно перемагають як єдиний
 *    учасник тендеру (get_top_risk_companies)
 *  - bankruptWinners: компанії з ВІДКРИТОЮ судовою справою про
 *    банкрутство/санацію (edr_extract.bankruptcy_info — НЕ is_terminated,
 *    те поле здебільшого ловить звичайну реорганізацію, не банкрутство;
 *    знайдено емпірично 2026-09-20 перед першим запуском), які досі
 *    виграють держтендери.
 *  - buyerSpotlight (2026-10-02): ротація по замовниках з високим %
 *    скасувань тендерів ПІСЛЯ подання заявок — працює на вже наявній
 *    історії, не залежить від свіжого синку (той навмисно вимкнений).
 *
 * Кожна знайдена стаття зберігається зі status='draft' — на сайт НІЧОГО
 * не йде напряму (запит користувача: "щоб мені прийшло повідомлення і я
 * ... дав апрув чи постити чи ні"). Наприкінці — один лист адміну з
 * посиланням на /admin/articles, якщо є що переглянути.
 *
 * Запуск: npm run generate-articles
 */

import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";
import { callClaude } from "../lib/anthropic";

const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  realtime: { transport: ws as any },
});

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const FROM_EMAIL = process.env.ALERT_FROM_EMAIL ?? "onboarding@resend.dev";
const SITE_URL = process.env.SITE_URL ?? "https://www.tender-intel.com";
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS ?? "")
  .split(",")
  .map((e) => e.trim())
  .filter(Boolean);

function slugify(title: string): string {
  const translit: Record<string, string> = {
    а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e", є: "ie", ж: "zh", з: "z",
    и: "y", і: "i", ї: "i", й: "i", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p",
    р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch",
    ь: "", ю: "iu", я: "ia", "'": "",
  };
  const base = title
    .toLowerCase()
    .split("")
    .map((ch) => translit[ch] ?? ch)
    .join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${base}-${Date.now().toString(36)}`; // суфікс проти колізій слагів
}

// Рахуємо масштаб (млрд/млн/тис.) самі — див. коментар біля виклику в
// weeklyDigest(). Округлення до 1 знаку після коми, кома як роздільник
// (укр. запис), завжди з " грн" в кінці.
function formatUahScale(n: number): string {
  const format = (v: number) => v.toFixed(1).replace(/\.0$/, "").replace(".", ",");
  if (n >= 1_000_000_000) return `${format(n / 1_000_000_000)} млрд грн`;
  if (n >= 1_000_000) return `${format(n / 1_000_000)} млн грн`;
  if (n >= 1_000) return `${format(n / 1_000)} тис. грн`;
  return `${Math.round(n).toLocaleString("uk-UA")} грн`;
}

// AI повертає жорстко структурований текст — простіше й надійніше за
// прохання "виведи JSON" (Haiku регулярно ламає екранування лапок у
// довгому кириличному тексті всередині JSON-рядків).
function parseAiOutput(raw: string): { title: string; excerpt: string; body: string } | null {
  const titleMatch = raw.match(/TITLE:\s*(.+)/);
  const excerptMatch = raw.match(/EXCERPT:\s*(.+)/);
  const bodyMatch = raw.match(/BODY:\s*([\s\S]+)/);
  if (!titleMatch || !bodyMatch) return null;
  return {
    title: titleMatch[1].trim(),
    excerpt: excerptMatch?.[1]?.trim() ?? "",
    body: bodyMatch[1].trim(),
  };
}

const SYSTEM_PROMPT = `Ти — редактор розділу новин TenderIntel (моніторинг державних тендерів Prozorro для українського бізнесу).
Пишеш стисло, по-діловому, українською мовою. ВИКОРИСТОВУЙ ЛИШЕ цифри й факти, надані в запиті — нічого не вигадуй, не додавай фактів, яких нема в даних.
Формулювання про компанії — обережні, статистичні ("свідчить про", "варто звернути увагу"), НЕ звинувачення чи висновок про порушення закону.
Легкий markdown у BODY: "## " для підзаголовків, "**текст**" для жирного, "- " для списку. Без HTML.
Відповідай СТРОГО у форматі:
TITLE: <заголовок, до 90 символів>
EXCERPT: <короткий підзаголовок-анонс, 1-2 речення>
BODY:
<текст статті, 200-400 слів>`;

async function generateOne(kind: "news", generator: string, userPrompt: string, dataSnapshot: unknown) {
  const result = await callClaude({
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: userPrompt }],
    maxTokens: 1500,
  });
  const parsed = parseAiOutput(result.text);
  if (!parsed || !parsed.title || !parsed.body) {
    console.error(`[${generator}] не вдалось розпарсити відповідь AI:`, result.text.slice(0, 300));
    return null;
  }
  const { error } = await supabase.from("articles").insert({
    kind,
    slug: slugify(parsed.title),
    title: parsed.title,
    excerpt: parsed.excerpt || null,
    content: parsed.body,
    data_snapshot: dataSnapshot as any,
    status: "draft",
    generator,
  });
  if (error) {
    console.error(`[${generator}] помилка збереження:`, error.message);
    return null;
  }
  console.log(`[${generator}] чернетку збережено: "${parsed.title}"`);
  return parsed.title;
}

// Захист від дублів (запит користувача 2026-09-21): risk_investigation і
// bankrupt_winners тягнуть "топ-список" з поки що вузького пулу кандидатів
// (тендерна історія має вік лише ~2-3 тижні) — без цієї перевірки той
// самий набір компаній публікувався б знову й знову майже ідентичним
// текстом. Порівнюємо ЄДРПОУ нового списку з тим, що зберігся в
// data_snapshot ОСТАННЬОЇ статті цього ж генератора (незалежно від
// статусу — навіть відхилена чернетка з тим самим списком означає "нічого
// нового"); Jaccard-перетин ≥75% — пропускаємо генерацію.
const DUPLICATE_OVERLAP_THRESHOLD = 0.75;

async function isNearDuplicateOfLast(generator: string, edrpous: string[]): Promise<boolean> {
  const { data: last } = await supabase
    .from("articles")
    .select("data_snapshot")
    .eq("generator", generator)
    .order("generated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const prevCompanies = (last?.data_snapshot as any)?.companies as { edrpou: string }[] | undefined;
  if (!prevCompanies || prevCompanies.length === 0) return false;

  const prevSet = new Set(prevCompanies.map((c) => c.edrpou));
  const curSet = new Set(edrpous);
  const intersectionSize = [...curSet].filter((e) => prevSet.has(e)).length;
  const unionSize = new Set([...prevSet, ...curSet]).size;
  const overlap = unionSize === 0 ? 0 : intersectionSize / unionSize;
  return overlap >= DUPLICATE_OVERLAP_THRESHOLD;
}

async function weeklyDigest() {
  // Рахуємо вікно від НАЙСВІЖІШОЇ дати в базі, а не від "зараз" — Sync
  // Prozorro тимчасово вимкнено (2026-09-20, ліміт хвилин GitHub Actions),
  // тож "останні 7 днів від зараз" стабільно повертав би 0 тендерів,
  // поки синхронізацію не увімкнуть назад.
  const { data: latest } = await supabase.from("tenders").select("date_published").order("date_published", { ascending: false }).limit(1).maybeSingle();
  const anchor = latest?.date_published ? new Date(latest.date_published) : new Date();
  const since = new Date(anchor.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

  // PostgREST кепить будь-який запит на 1000 рядків незалежно від .limit()
  // (та сама пастка, що вже ловили на sitemap.ts і карті аукціонів) —
  // реальна пагінація, інакше totalValue/totalTenders тихо занижувались
  // би для будь-якого тижня з 1000+ тендерів (знайдено 2026-09-21: AI
  // побачив рівно 1000 рядків і сам "домалював" заголовок до неправдивого
  // "1 трильйон" — річ не тільки в занижених даних, а й у тому, що кругле
  // число 1000 виглядало як межа вибірки, а не факт).
  const PAGE = 1000;
  type TenderRow = { title: string; category: string | null; estimated_value: number | null; currency: string | null; buyers: any };
  const tenders: TenderRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("tenders")
      .select("title, category, estimated_value, currency, buyers(name, region)")
      .gte("date_published", since)
      .not("estimated_value", "is", null)
      .range(from, from + PAGE - 1);
    if (error || !data) break;
    tenders.push(...(data as any));
    if (data.length < PAGE) break;
  }
  if (tenders.length === 0) {
    console.log("[weekly_digest] замало даних за тиждень — пропускаю");
    return null;
  }

  const totalValue = tenders.reduce((sum, t) => sum + (t.estimated_value ?? 0), 0);
  const biggest = [...tenders].sort((a, b) => (b.estimated_value ?? 0) - (a.estimated_value ?? 0))[0];
  const categoryCounts: Record<string, number> = {};
  for (const t of tenders) {
    const cat = t.category ?? "Без категорії";
    categoryCounts[cat] = (categoryCounts[cat] ?? 0) + 1;
  }
  const topCategory = Object.entries(categoryCounts).sort((a, b) => b[1] - a[1])[0];
  const uniqueBuyers = new Set(tenders.map((t) => (t.buyers as any)?.name).filter(Boolean)).size;

  const snapshot = {
    period: `${since.slice(0, 10)} — ${anchor.toISOString().slice(0, 10)}`,
    totalTenders: tenders.length,
    totalValue: Math.round(totalValue),
    biggestTender: { title: biggest.title, value: biggest.estimated_value, buyer: (biggest.buyers as any)?.name },
    topCategory: topCategory ? { name: topCategory[0], count: topCategory[1] } : null,
    uniqueBuyers,
  };

  // Переклад числа в "млрд/млн" рахуємо САМІ й віддаємо AI готовою фразою
  // — знайдено 2026-09-21: AI написав у заголовку "1 трильйон" замість
  // реальних 5,7 млрд (175x помилка) навіть з чіткою вказівкою "лише ці
  // дані" — переведення масштабу вручну самим текстовим AI виявилось
  // ненадійним, тому саму арифметику робимо в коді, а AI лише копіює
  // формулювання.
  const formattedValue = formatUahScale(snapshot.totalValue);
  const formattedBiggest = biggest.estimated_value != null ? formatUahScale(biggest.estimated_value) : "—";

  const prompt = `Дані про тендери на Prozorro за останній тиждень (${snapshot.period}):
- Всього оголошено тендерів: ${snapshot.totalTenders}
- Сумарна очікувана вартість: ${formattedValue} (ТОЧНО ${snapshot.totalValue.toLocaleString("uk-UA")} грн)
- Кількість унікальних замовників: ${snapshot.uniqueBuyers}
- Найбільший тендер: "${biggest.title}" — ${formattedBiggest}, замовник: ${(biggest.buyers as any)?.name ?? "—"}
- Найактивніша категорія: ${topCategory ? `${topCategory[0]} (${topCategory[1]} тендерів)` : "—"}

ВАЖЛИВО: для обох сум (сумарна вартість і найбільший тендер) використовуй РІВНО формулювання, надане вище ("${formattedValue}" і "${formattedBiggest}") — не перераховуй масштаб (мільйони/мільярди) самостійно, просто скопіюй ці фрази.

Напиши тижневий огляд тендерного ринку на основі ЛИШЕ цих даних.`;

  return generateOne("news", "weekly_digest", prompt, snapshot);
}

async function riskInvestigation() {
  const { data, error } = await supabase.rpc("get_top_risk_companies", { p_min_wins: 5, p_limit: 8 });
  if (error || !data || data.length === 0) {
    console.log("[risk_investigation] замало даних — пропускаю");
    return null;
  }

  if (await isNearDuplicateOfLast("risk_investigation", data.map((c: any) => c.edrpou))) {
    console.log("[risk_investigation] топ-список майже не змінився з минулої статті — пропускаю, щоб не дублювати");
    return null;
  }

  const list = data
    .map((c: any) => `- ${c.name} (ЄДРПОУ ${c.edrpou}): ${c.total_wins} перемог, з них ${c.sole_bidder_wins} (${c.sole_bidder_win_pct}%) — як єдиний учасник тендеру`)
    .join("\n");

  const prompt = `Дані з нашої бази учасників тендерів Prozorro — компанії, що найчастіше перемагають, БУВШИ ЄДИНИМ учасником тендеру (тобто без реальної конкуренції за ціну):
${list}

Це статистичний сигнал для перевірки, НЕ доказ порушення — багато причин можуть бути законними (вузька спеціалізація, складна закупівля). Напиши статтю-огляд на основі ЛИШЕ цих даних, поясни методологію коротко, наголоси, що це привід придивитись, а не звинувачення.`;

  return generateOne("news", "risk_investigation", prompt, { companies: data });
}

async function bankruptWinners() {
  const { data, error } = await supabase.rpc("get_bankrupt_winners", { p_limit: 8 });
  if (error || !data || data.length === 0) {
    console.log("[bankrupt_winners] замало даних — пропускаю");
    return null;
  }

  if (await isNearDuplicateOfLast("bankrupt_winners", data.map((c: any) => c.edrpou))) {
    console.log("[bankrupt_winners] топ-список майже не змінився з минулої статті — пропускаю, щоб не дублювати");
    return null;
  }

  // Запит користувача 2026-09-21: підкріплювати датами — виграв тендер ДО
  // чи ПІСЛЯ внесення справи про банкрутство в реєстр, а не просто
  // "має банкрутство і має перемоги" без хронології (набагато цікавіше й
  // точніше). OP_DATE у bankruptcy_info — формат "ДД.ММ.РРРР".
  function parseUaDate(s: string | undefined | null): Date | null {
    const m = s?.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (!m) return null;
    return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  }

  const list = data
    .map((c: any) => {
      const reason = (c.bankruptcy_info?.match(/<REASON>(.*?)<\/REASON>/)?.[1] ?? "").trim();
      const state = (c.bankruptcy_info?.match(/<SBJ_STATE>(.*?)<\/SBJ_STATE>/)?.[1] ?? "").trim();
      const opDateStr = c.bankruptcy_info?.match(/<OP_DATE>(.*?)<\/OP_DATE>/)?.[1] ?? null;
      const opDate = parseUaDate(opDateStr);
      const winDates: string[] = c.win_dates ?? [];

      let timing = "хронологію перемог відносно дати банкрутства встановити не вдалось";
      if (opDate && winDates.length > 0) {
        const before = winDates.filter((d) => new Date(d) < opDate).length;
        const after = winDates.length - before;
        timing = `з них ${before} перемог ДО внесення справи в реєстр (${opDateStr}) і ${after} ПІСЛЯ`;
      }

      return `- ${c.name} (ЄДРПОУ ${c.edrpou}): ${c.wins} перемог у тендерах Prozorro. Статус за ЄДР: ${state || "—"} (${reason || "—"}), дата внесення справи: ${opDateStr ?? "—"}. ${timing}.`;
    })
    .join("\n");

  const prompt = `Дані з нашої бази: компанії, щодо яких у ЄДР відкрита судова справа про банкрутство/санацію (офіційний реєстр, дані Мін'юсту), і які при цьому виграли реальні тендери на Prozorro:
${list}

ВАЖЛИВО: для кожної компанії явно вкажи в тексті, скільки перемог було ДО і скільки ПІСЛЯ дати внесення справи про банкрутство в реєстр (якщо ця хронологія відома) — перемога вже ПІСЛЯ визнання банкрутом набагато промовистіша, ніж стара перемога до фінансових проблем, і це варто підкреслити окремо. Напиши статтю на основі ЛИШЕ цих даних.`;

  return generateOne("news", "bankrupt_winners", prompt, { companies: data });
}

// Четвертий генератор (2026-10-02, запит користувача: "додай інший
// генератор статей також") — ротує по ЗАМОВНИКАХ з високим % скасувань
// (get_buyer_spotlight_candidate, та сама метрика, що на /buyer/[id]),
// а не по "топ-списку на цей тиждень" — тому НЕ залежить від
// свіжих даних Prozorro-синку (він навмисно вимкнений з 25.09) і не
// підпадає під isNearDuplicateOfLast-захист risk_investigation/
// bankrupt_winners: кожен запуск виключає вже висвітлених замовників
// (data_snapshot.buyer_id минулих статей цього генератора), тож просто
// переходить до наступного кандидата.
async function buyerSpotlight() {
  const { data: covered } = await supabase.from("articles").select("data_snapshot").eq("generator", "buyer_spotlight");
  const excludeIds = (covered ?? [])
    .map((a: any) => a.data_snapshot?.buyer_id)
    .filter((id: unknown): id is string => typeof id === "string");

  const { data, error } = await supabase.rpc("get_buyer_spotlight_candidate", { p_exclude_ids: excludeIds });
  if (error || !data || data.length === 0) {
    console.log("[buyer_spotlight] немає нових кандидатів (усі вже висвітлені чи замало даних) — пропускаю");
    return null;
  }
  const buyer = data[0];

  // Пара конкретних скасованих тендерів — для живого прикладу в тексті,
  // не лише сухий відсоток.
  const { data: cancelledSample } = await supabase
    .from("tenders")
    .select("title, estimated_value, currency")
    .eq("buyer_id", buyer.buyer_id)
    .eq("status", "cancelled")
    .order("date_published", { ascending: false })
    .limit(3);

  const examples = (cancelledSample ?? [])
    .map((t: any) => `- "${t.title}"${t.estimated_value ? ` (${formatUahScale(t.estimated_value)})` : ""}`)
    .join("\n");

  const prompt = `Дані з нашої бази про замовника держзакупівель на Prozorro:
Замовник: ${buyer.name} (${buyer.region ?? "регіон не вказано"})
Всього тендерів в нашій базі: ${buyer.total_tenders}
З них скасовано вже ПІСЛЯ публікації (тобто після того, як постачальники встигли підготувати й подати заявки): ${buyer.cancelled_tenders} (${buyer.cancel_pct}%)

Приклади скасованих тендерів цього замовника:
${examples || "(конкретні приклади недоступні)"}

Для порівняння: середній показник скасувань по всіх замовниках системи — менше 1%, тож ${buyer.cancel_pct}% — помітний викид.

Напиши статтю на основі ЛИШЕ цих даних — поясни, чому скасування тендеру ПІСЛЯ подання заявок є реальною проблемою для постачальників (витрачений час і ресурси на підготовку документів), і чому такий високий відсоток у цього конкретного замовника вартий уваги. Без звинувачень — це статистичний сигнал, причини можуть бути різні (бюджетні зміни, зміна потреби тощо), просто привід бути уважнішим, подаючись на тендери саме цього замовника.`;

  return generateOne("news", "buyer_spotlight", prompt, { buyer_id: buyer.buyer_id, ...buyer });
}

async function notifyAdmin(generated: string[]) {
  if (generated.length === 0 || !RESEND_API_KEY || ADMIN_EMAILS.length === 0) return;
  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to: ADMIN_EMAILS,
        subject: `TenderIntel: ${generated.length} нових чернеток статей на перевірку`,
        html: `<p>Згенеровано ${generated.length} чернеток:</p><ul>${generated.map((t) => `<li>${t}</li>`).join("")}</ul><p><a href="${SITE_URL}/admin/articles">Переглянути й опублікувати →</a></p>`,
      }),
    });
    console.log("Лист адміну надіслано.");
  } catch (err) {
    console.error("Помилка надсилання листа адміну:", err);
  }
}

async function main() {
  console.log("Генерую чернетки статей...");
  const results = await Promise.all([weeklyDigest(), riskInvestigation(), bankruptWinners(), buyerSpotlight()]);
  const generated = results.filter((r): r is string => r !== null);
  await notifyAdmin(generated);
  console.log(`Готово. Згенеровано чернеток: ${generated.length}/3.`);
}

main().catch((err) => {
  console.error("Помилка генерації статей:", err);
  process.exit(1);
});
