/**
 * scrape-contacts.ts
 *
 * Фаза 0: знаходимо офіційний сайт компанії з нашої бази (companies) через
 * DuckDuckGo і витягуємо ПУБЛІЧНИЙ корпоративний email/телефон.
 *
 * ВАЖЛИВО: збираємо тільки загальні корпоративні контакти. Персональні
 * дані конкретних людей не шукаємо і не зберігаємо.
 *
 * Змінено проти попередньої версії:
 * - Менші партії за замовчуванням (30 замість 80) — DuckDuckGo починає
 *   блокувати після певного обсягу запитів поспіль, менші партії менш
 *   помітні
 * - Довші й випадковіші паузи між запитами
 * - Якщо блоки йдуть поспіль кілька разів — скрипт ЗУПИНЯЄТЬСЯ сам,
 *   замість того щоб і далі даремно перебирати компанії, поки все заблоковано
 * - Усі мережеві виклики в try/catch — обрив зʼєднання більше не валить
 *   увесь скрипт (це і була причина краху з ECONNRESET)
 *
 * Запуск: npm run contacts
 */

import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { realtime: { transport: ws as any } }
);

const MAX_COMPANIES_PER_RUN = 30;
const MAX_CONSECUTIVE_BLOCKS = 5; // якщо стільки блоків поспіль — зупиняємось

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const PHONE_REGEX = /(?:\+?38)?[\s(]*0\d{2}[\s)]*[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/g;

const BLOCKED_DOMAINS = [
  "prozorro.gov.ua", "youcontrol.com.ua", "clarity-project.info", "opendatabot.ua",
  "facebook.com", "instagram.com", "linkedin.com", "duckduckgo.com", "wikipedia.org",
];

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelay(min: number, max: number) {
  return sleep(min + Math.random() * (max - min));
}

function cleanCompanyName(name: string): string {
  return name
    .replace(/^(ТОВ|ТзОВ|ПП|ПрАТ|ПАТ|ФОП|ДП|КП)\s+/i, "")
    .replace(/["'«»]/g, "")
    .trim();
}

// Обгортка з try/catch — мережева помилка більше не валить весь процес
async function findCompanyWebsite(companyName: string): Promise<{ url: string | null; ddgBlocked: boolean }> {
  try {
    const cleanName = cleanCompanyName(companyName);
    const query = encodeURIComponent(`"${cleanName}" сайт компанії`);
    const url = `https://html.duckduckgo.com/html/?q=${query}`;

    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36",
        "Accept-Language": "uk-UA,uk;q=0.9",
      },
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) {
      return { url: null, ddgBlocked: true };
    }

    const html = await res.text();
    const linkMatches = [...html.matchAll(/class="result__a"[^>]*href="([^"]+)"/g)];

    if (linkMatches.length === 0) {
      const looksBlocked = html.length < 3000 || html.includes("anomaly") || html.includes("blocked");
      return { url: null, ddgBlocked: looksBlocked };
    }

    for (const match of linkMatches) {
      let rawHref = match[1];
      let realUrl: string | null = null;
      try {
        if (rawHref.includes("uddg=")) {
          const uddgParam = new URLSearchParams(rawHref.split("?")[1]).get("uddg");
          realUrl = uddgParam ? decodeURIComponent(uddgParam) : null;
        } else {
          realUrl = rawHref.startsWith("http") ? rawHref : `https:${rawHref}`;
        }
        if (!realUrl) continue;
        const host = new URL(realUrl).hostname.replace(/^www\./, "");
        if (BLOCKED_DOMAINS.some((blocked) => host.includes(blocked))) continue;
        return { url: realUrl, ddgBlocked: false };
      } catch {
        continue;
      }
    }

    return { url: null, ddgBlocked: false };
  } catch (err) {
    // Обрив зʼєднання, таймаут тощо — трактуємо як тимчасовий блок і йдемо далі
    return { url: null, ddgBlocked: true };
  }
}

async function extractContactsFromSite(siteUrl: string): Promise<{ email: string | null; phone: string | null }> {
  try {
    const res = await fetch(siteUrl, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return { email: null, phone: null };
    const html = await res.text();

    const emailMatches = html.match(EMAIL_REGEX);
    const email = emailMatches
      ? emailMatches.find((e) => /^(info|office|sales|contact|hello|zakupki|tender)@/i.test(e)) ?? emailMatches[0]
      : null;

    const phoneMatches = html.match(PHONE_REGEX);
    const phone = phoneMatches ? phoneMatches[0].replace(/\s+/g, " ").trim() : null;

    return { email, phone };
  } catch {
    return { email: null, phone: null };
  }
}

async function main() {
  console.log("Старт збору контактів (DuckDuckGo)...");

  const { data: companies, error } = await supabase
    .from("companies")
    .select("id, name, edrpou")
    .order("total_wins", { ascending: false })
    .limit(MAX_COMPANIES_PER_RUN * 3);

  if (error) throw error;

  let processed = 0;
  let found = 0;
  let noWebsite = 0;
  let ddgBlockedCount = 0;
  let consecutiveBlocks = 0;
  let websiteButNoContact = 0;
  let stoppedEarly = false;

  for (const company of companies ?? []) {
    if (processed >= MAX_COMPANIES_PER_RUN) break;

    const { data: existing } = await supabase
      .from("outreach_contacts")
      .select("id")
      .eq("company_id", company.id)
      .maybeSingle();

    if (existing) continue;

    processed++;
    console.log(`[${processed}/${MAX_COMPANIES_PER_RUN}] Шукаю: ${company.name}`);

    const { url: website, ddgBlocked } = await findCompanyWebsite(company.name);

    if (ddgBlocked) {
      ddgBlockedCount++;
      consecutiveBlocks++;
      console.log(`  → DuckDuckGo блокує запит (${consecutiveBlocks} поспіль)`);

      if (consecutiveBlocks >= MAX_CONSECUTIVE_BLOCKS) {
        console.log(`\nЗУПИНКА: ${MAX_CONSECUTIVE_BLOCKS} блоків поспіль — DuckDuckGo явно тимчасово банить.`);
        console.log(`Не витрачаємо решту компаній даремно. Спробуй запустити цей скрипт знову хвилин через 30-60.`);
        stoppedEarly = true;
        break;
      }
      // Раз заблокували — робимо довшу паузу перед наступною спробою
      await randomDelay(8000, 15000);
      continue;
    } else {
      consecutiveBlocks = 0;
    }

    let email: string | null = null;
    let phone: string | null = null;

    if (website) {
      console.log(`  → сайт знайдено: ${website}`);
      const result = await extractContactsFromSite(website);
      email = result.email;
      phone = result.phone;

      if (!email && !phone) {
        for (const path of ["/contacts", "/kontakty", "/contact-us", "/about"]) {
          const r = await extractContactsFromSite(website.replace(/\/$/, "") + path);
          email = email ?? r.email;
          phone = phone ?? r.phone;
          if (email || phone) break;
        }
      }
      if (!email && !phone) websiteButNoContact++;
    } else {
      noWebsite++;
    }

    await supabase.from("outreach_contacts").insert({
      company_id: company.id,
      email,
      phone,
      source: website ? "company_website" : null,
    });

    if (email || phone) {
      found++;
      console.log(`  → знайдено: ${email ?? "—"} / ${phone ?? "—"}`);
    } else {
      console.log(`  → нічого не знайдено`);
    }

    await randomDelay(3000, 6500);
  }

  console.log(`\nЗавершено${stoppedEarly ? " (достроково через блоки)" : ""}. Перевірено: ${processed}`);
  console.log(`  Знайдено контакт: ${found}`);
  console.log(`  Сайт не знайдено (реально): ${noWebsite}`);
  console.log(`  Сайт знайдено, але без контактів: ${websiteButNoContact}`);
  console.log(`  Блоків DuckDuckGo: ${ddgBlockedCount}`);
}

main().catch((err) => {
  console.error("Помилка збору контактів:", err);
  process.exit(1);
});
