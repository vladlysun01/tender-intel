/**
 * check-sale-alerts.ts
 *
 * Той самий патерн, що й check-alerts.ts (тендери), але для лотів
 * Prozorro.Продажі: instant/weekly підписки (sale_lot_subscriptions),
 * дедуплікація через sale_lot_alert_log, Resend для відправки.
 *
 * Запуск: npm run check-sale-alerts
 */

import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { realtime: { transport: ws as any } }
);

const RESEND_API_KEY = process.env.RESEND_API_KEY!;
const FROM_EMAIL = process.env.ALERT_FROM_EMAIL ?? "onboarding@resend.dev";
const APP_URL = process.env.APP_URL ?? "https://tender-intel-blue.vercel.app";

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

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

async function sendEmail(to: string, subject: string, html: string) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM_EMAIL, to, subject, html }),
  });
  if (!res.ok) throw new Error(`Resend помилка ${res.status}: ${await res.text()}`);
}

function buildEmailHtml(title: string, lots: any[]) {
  return `
    <h2>${title}</h2>
    <ul>
      ${lots
        .map(
          (l: any) => `
        <li style="margin-bottom:16px;">
          <strong><a href="${APP_URL}/sales/${l.id}">${l.title}</a></strong><br/>
          ${methodLabel(l.selling_method)} · ${l.region ?? "—"}${l.locality ? ", " + l.locality : ""}<br/>
          ${formatMoney(l.value_amount, l.currency)}
        </li>`
        )
        .join("")}
    </ul>
    <p style="color:#888;font-size:12px;">TenderIntel · Prozorro.Продажі</p>
  `;
}

async function fetchMatchingLots(sub: any, since: string) {
  // sub.selling_method зберігає ГРУПОВУНАЗВУ (methodLabel), не сирий ENUM
  // Prozorro — /sales-форма підписки групує 14 сирих варіантів у ~6 людських
  // назв (раніше показувала "Оренда майна" чотири рази поспіль, полагоджено
  // 2026-09-18), тому й фільтрувати тут треба за назвою, не точним
  // співпадінням. Через це .eq() на selling_method не працює — фільтруємо
  // в JS після вибірки, і тому без DB-рівня .limit(50) (інакше можна
  // відсікти саме потрібні рядки ще до фільтра).
  let query = supabase
    .from("sale_lots")
    .select("id, title, selling_method, region, locality, value_amount, currency")
    .gte("date_published", since)
    .order("date_published", { ascending: false })
    .limit(500);

  if (sub.region) query = query.eq("region", sub.region);
  if (sub.min_value) query = query.gte("value_amount", sub.min_value);
  if (sub.max_value) query = query.lte("value_amount", sub.max_value);

  const { data, error } = await query;
  if (error) throw error;

  let lots = data ?? [];
  if (sub.selling_method) lots = lots.filter((l: any) => methodLabel(l.selling_method) === sub.selling_method);
  return lots.slice(0, 50);
}

async function filterUnsent(sub: any, lots: any[]) {
  const newOnes: any[] = [];
  for (const l of lots) {
    const { data: existing } = await supabase
      .from("sale_lot_alert_log")
      .select("id")
      .eq("subscription_id", sub.id)
      .eq("lot_id", l.id)
      .maybeSingle();
    if (!existing) newOnes.push(l);
  }
  return newOnes;
}

async function logSent(sub: any, lots: any[]) {
  for (const l of lots) {
    await supabase.from("sale_lot_alert_log").insert({ subscription_id: sub.id, lot_id: l.id });
  }
}

function buildWatchEmailHtml(entityName: string, lots: any[]) {
  return `
    <h2>Нова активність: ${entityName}</h2>
    <ul>
      ${lots
        .map(
          (l: any) => `
        <li style="margin-bottom:16px;">
          <strong><a href="${APP_URL}/sales/${l.id}">${l.title}</a></strong><br/>
          Роль: ${l.role === "seller" ? "продавець" : "учасник"}${l.is_winner ? " · 🏆 переможець" : ""}<br/>
          ${formatMoney(l.value_amount, l.currency)}
        </li>`
        )
        .join("")}
    </ul>
    <p style="color:#888;font-size:12px;">TenderIntel · стеження за ЄДРПОУ на Prozorro.Продажі</p>
  `;
}

// Стеження за ЄДРПОУ — той самий принцип, що checkCompanyWatches у
// check-alerts.ts (тендери), але без нормалізованої таблиці компаній:
// новий лот, де обраний ЄДРПОУ фігурує ПРОДАВЦЕМ (sale_lots.seller_edrpou)
// АБО УЧАСНИКОМ (sale_lot_bids.bidder_edrpou), з часу останньої перевірки.
async function checkSaleWatches(instantSince: string): Promise<number> {
  console.log("\n=== Стеження за ЄДРПОУ (продажі) ===");

  const { data: watches, error } = await supabase.from("sale_watches").select("*").eq("is_active", true);
  if (error) {
    console.error("Помилка завантаження sale_watches:", error);
    return 0;
  }
  if (!watches || watches.length === 0) {
    console.log("Немає активних стежень.");
    return 0;
  }

  console.log(`Активних стежень: ${watches.length}`);
  let totalSent = 0;

  for (const watch of watches as any[]) {
    const entityName = watch.entity_name ?? `ЄДРПОУ ${watch.edrpou}`;
    const isWeekly = watch.frequency === "weekly";
    console.log(`\n— ${watch.email} стежить за "${entityName}" (${isWeekly ? "тижневий дайджест" : "миттєво"})`);

    let since = instantSince;
    if (isWeekly) {
      const lastSent = watch.last_digest_sent_at ? new Date(watch.last_digest_sent_at) : null;
      const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      if (lastSent && lastSent > weekAgo) {
        console.log(`  Ще не минув тиждень з останнього дайджесту, пропускаю.`);
        continue;
      }
      since = (lastSent ?? weekAgo).toISOString();
    }

    const [asSeller, asBidder] = await Promise.all([
      supabase
        .from("sale_lots")
        .select("id, title, selling_method, value_amount, currency")
        .eq("seller_edrpou", watch.edrpou)
        .gte("date_published", since),
      supabase
        .from("sale_lot_bids")
        .select("lot_id, bid_amount, is_winner, date_submitted, sale_lots(id, title, currency)")
        .eq("bidder_edrpou", watch.edrpou)
        .gte("date_submitted", since),
    ]);

    const items: any[] = [
      ...(asSeller.data ?? []).map((l: any) => ({ id: l.id, title: l.title, role: "seller", value_amount: l.value_amount, currency: l.currency, is_winner: false })),
      ...(asBidder.data ?? []).map((b: any) => ({ id: b.sale_lots?.id ?? b.lot_id, title: b.sale_lots?.title ?? "—", role: "bidder", value_amount: b.bid_amount, currency: b.sale_lots?.currency, is_winner: b.is_winner })),
    ];

    if (items.length === 0) {
      console.log("  Нової активності немає.");
      if (isWeekly) await supabase.from("sale_watches").update({ last_digest_sent_at: new Date().toISOString() }).eq("id", watch.id);
      continue;
    }

    const newOnes: any[] = [];
    for (const item of items) {
      const { data: existing } = await supabase
        .from("sale_watch_alert_log")
        .select("id")
        .eq("watch_id", watch.id)
        .eq("lot_id", item.id)
        .maybeSingle();
      if (!existing) newOnes.push(item);
    }

    console.log(`  Нових подій: ${newOnes.length}`);
    if (newOnes.length === 0) {
      if (isWeekly) await supabase.from("sale_watches").update({ last_digest_sent_at: new Date().toISOString() }).eq("id", watch.id);
      continue;
    }

    try {
      await sendEmail(
        watch.email,
        isWeekly ? `TenderIntel: тижневий дайджест — ${entityName}` : `TenderIntel: нова активність — ${entityName}`,
        buildWatchEmailHtml(entityName, newOnes)
      );
      console.log(`  Надіслано: ${newOnes.length} подій`);
      totalSent++;
      for (const item of newOnes) {
        await supabase.from("sale_watch_alert_log").insert({ watch_id: watch.id, lot_id: item.id });
      }
      if (isWeekly) await supabase.from("sale_watches").update({ last_digest_sent_at: new Date().toISOString() }).eq("id", watch.id);
    } catch (err) {
      console.error(`  Помилка відправки:`, err);
    }
  }

  return totalSent;
}

async function main() {
  if (!RESEND_API_KEY) {
    console.error("Відсутній RESEND_API_KEY у .env.");
    process.exit(1);
  }

  console.log("Перевірка алертів по лотах Prozorro.Продажі...");

  const hoursBack = Number(process.env.ALERT_CHECK_HOURS ?? 24);
  const instantSince = new Date(Date.now() - hoursBack * 60 * 60 * 1000).toISOString();

  const { data: subs, error: subsError } = await supabase
    .from("sale_lot_subscriptions")
    .select("*")
    .eq("is_active", true);

  if (subsError) throw subsError;

  let totalSent = 0;

  if (!subs || subs.length === 0) {
    console.log("Немає активних підписок на лоти.");
  } else {
    console.log(`Активних підписок: ${subs.length}`);

    for (const sub of subs) {
      const isWeekly = sub.frequency === "weekly";
      console.log(
        `\n— ${sub.email} (${isWeekly ? "тижневий дайджест" : "миттєво"}, метод=${sub.selling_method ?? "-"}, регіон=${sub.region ?? "-"})`
      );

      if (isWeekly) {
        const lastSent = sub.last_digest_sent_at ? new Date(sub.last_digest_sent_at) : null;
        const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
        if (lastSent && lastSent > weekAgo) {
          console.log(`  Ще не минув тиждень з останнього дайджесту, пропускаю.`);
          continue;
        }
        const since = (lastSent ?? weekAgo).toISOString();
        const lots = await fetchMatchingLots(sub, since);
        console.log(`  Лотів за тиждень: ${lots.length}`);
        if (lots.length === 0) {
          await supabase.from("sale_lot_subscriptions").update({ last_digest_sent_at: new Date().toISOString() }).eq("id", sub.id);
          continue;
        }
        try {
          await sendEmail(sub.email, `TenderIntel: тижневий дайджест лотів (${lots.length})`, buildEmailHtml("Твій тижневий дайджест лотів Prozorro.Продажі", lots));
          console.log(`  Дайджест надіслано: ${lots.length} лотів`);
          totalSent++;
          await supabase.from("sale_lot_subscriptions").update({ last_digest_sent_at: new Date().toISOString() }).eq("id", sub.id);
        } catch (err) {
          console.error(`  Помилка відправки дайджесту:`, err);
        }
      } else {
        const lots = await fetchMatchingLots(sub, instantSince);
        console.log(`  Знайдено лотів: ${lots.length}`);
        if (lots.length === 0) continue;
        const newOnes = await filterUnsent(sub, lots);
        console.log(`  Ще не надсилались раніше: ${newOnes.length}`);
        if (newOnes.length === 0) continue;
        try {
          await sendEmail(sub.email, `TenderIntel: ${newOnes.length} нових лотів`, buildEmailHtml("Нові лоти за твоїми критеріями", newOnes));
          console.log(`  Надіслано: ${newOnes.length} лотів`);
          totalSent++;
          await logSent(sub, newOnes);
        } catch (err) {
          console.error(`  Помилка відправки:`, err);
        }
      }
    }
  }

  const watchesSent = await checkSaleWatches(instantSince);
  totalSent += watchesSent;

  console.log(`\nЗавершено. Листів відправлено: ${totalSent}`);
}

main().catch((err) => {
  console.error("Помилка перевірки алертів по лотах:", err);
  process.exit(1);
});
