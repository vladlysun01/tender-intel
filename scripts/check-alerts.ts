/**
 * check-alerts.ts
 *
 * Перевіряє тендери і зіставляє їх з активними підписками
 * (email_subscriptions), надсилає email через Resend.
 *
 * Підтримує два режими на підписку (поле frequency):
 * - 'instant' — перевіряється кожен запуск скрипта, вікно ALERT_CHECK_HOURS
 *   (типово 24 год). Скрипт розрахований на частий запуск (cron щогодини).
 * - 'weekly' — раз на 7 днів компілюється дайджест за весь тиждень,
 *   незалежно від того, як часто сам скрипт запускається. Використовує
 *   last_digest_sent_at, щоб не слати частіше за раз на тиждень.
 *
 * ВАЖЛИВО: Resend призначений для транзакційних листів людям, які самі
 * підписались (opt-in) — НЕ для холодних розсилок.
 *
 * Налаштування: RESEND_API_KEY у .env (resend.com, безкоштовно)
 * Запуск: npm run check-alerts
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

async function sendEmail(to: string, subject: string, html: string) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: FROM_EMAIL, to, subject, html }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Resend помилка ${res.status}: ${body}`);
  }
}

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

function buildEmailHtml(title: string, tenders: any[]) {
  return `
    <h2>${title}</h2>
    <ul>
      ${tenders
        .map(
          (t: any) => `
        <li style="margin-bottom:16px;">
          <strong>${t.title}</strong><br/>
          ${t.buyers?.name ?? "Невідомий замовник"} · ${t.buyers?.region ?? "—"}<br/>
          ${formatMoney(t.estimated_value, t.currency)}
        </li>`
        )
        .join("")}
    </ul>
    <p style="color:#888;font-size:12px;">TenderIntel · дані Prozorro</p>
  `;
}

async function fetchMatchingTenders(sub: any, since: string) {
  let query = supabase
    .from("tenders")
    .select("id, title, category, cpv_code, estimated_value, currency, date_published, buyers(name, region)")
    .gte("date_published", since)
    .order("date_published", { ascending: false })
    .limit(50);

  if (sub.category) query = query.eq("category", sub.category);
  if (sub.min_value) query = query.gte("estimated_value", sub.min_value);

  const { data, error } = await query;
  if (error) throw error;

  return (data ?? []).filter((t: any) => (sub.region ? t.buyers?.region === sub.region : true));
}

async function filterUnsent(sub: any, tenders: any[]) {
  const newOnes: any[] = [];
  for (const t of tenders) {
    const { data: existing } = await supabase
      .from("email_alert_log")
      .select("id")
      .eq("subscription_id", sub.id)
      .eq("tender_id", t.id)
      .maybeSingle();
    if (!existing) newOnes.push(t);
  }
  return newOnes;
}

async function logSent(sub: any, tenders: any[]) {
  for (const t of tenders) {
    await supabase.from("email_alert_log").insert({ subscription_id: sub.id, tender_id: t.id });
  }
}

async function main() {
  if (!RESEND_API_KEY) {
    console.error("Відсутній RESEND_API_KEY у .env.");
    process.exit(1);
  }

  console.log("Перевірка алертів...");

  const hoursBack = Number(process.env.ALERT_CHECK_HOURS ?? 24);
  const instantSince = new Date(Date.now() - hoursBack * 60 * 60 * 1000).toISOString();
  console.log(`Вікно для миттєвих алертів: ${hoursBack} год`);

  const { data: subs, error: subsError } = await supabase
    .from("email_subscriptions")
    .select("*")
    .eq("is_active", true);

  if (subsError) throw subsError;
  if (!subs || subs.length === 0) {
    console.log("Немає активних підписок.");
    return;
  }

  console.log(`Активних підписок: ${subs.length}`);
  let totalSent = 0;

  for (const sub of subs) {
    const isWeekly = sub.frequency === "weekly";
    console.log(
      `\n— ${sub.email} (${isWeekly ? "тижневий дайджест" : "миттєво"}, категорія=${sub.category ?? "-"}, регіон=${sub.region ?? "-"})`
    );

    if (isWeekly) {
      const lastSent = sub.last_digest_sent_at ? new Date(sub.last_digest_sent_at) : null;
      const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

      if (lastSent && lastSent > weekAgo) {
        console.log(`  Ще не минув тиждень з останнього дайджесту (${lastSent.toISOString()}), пропускаю.`);
        continue;
      }

      const since = (lastSent ?? weekAgo).toISOString();
      const tenders = await fetchMatchingTenders(sub, since);
      console.log(`  Тендерів за тиждень: ${tenders.length}`);

      if (tenders.length === 0) {
        // Все одно оновлюємо позначку, щоб не перевіряти цю підписку щогодини даремно
        await supabase.from("email_subscriptions").update({ last_digest_sent_at: new Date().toISOString() }).eq("id", sub.id);
        continue;
      }

      const html = buildEmailHtml("Твій тижневий дайджест тендерів", tenders);
      try {
        await sendEmail(sub.email, `TenderIntel: тижневий дайджест (${tenders.length} тендерів)`, html);
        console.log(`  Дайджест надіслано: ${tenders.length} тендерів`);
        totalSent++;
        await supabase
          .from("email_subscriptions")
          .update({ last_digest_sent_at: new Date().toISOString() })
          .eq("id", sub.id);
      } catch (err) {
        console.error(`  Помилка відправки дайджесту:`, err);
      }
    } else {
      const tenders = await fetchMatchingTenders(sub, instantSince);
      console.log(`  Знайдено тендерів: ${tenders.length}`);
      if (tenders.length === 0) continue;

      const newOnes = await filterUnsent(sub, tenders);
      console.log(`  Ще не надсилались раніше: ${newOnes.length}`);
      if (newOnes.length === 0) continue;

      const html = buildEmailHtml("Нові тендери за твоїми критеріями", newOnes);
      try {
        await sendEmail(sub.email, `TenderIntel: ${newOnes.length} нових тендерів`, html);
        console.log(`  Надіслано: ${newOnes.length} тендерів`);
        totalSent++;
        await logSent(sub, newOnes);
      } catch (err) {
        console.error(`  Помилка відправки:`, err);
      }
    }
  }

  console.log(`\nЗавершено. Листів відправлено: ${totalSent}`);
}

main().catch((err) => {
  console.error("Помилка перевірки алертів:", err);
  process.exit(1);
});
