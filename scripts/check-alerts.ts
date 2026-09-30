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
 * ДОДАТКОВО: стеження за компаніями-конкурентами (company_watches) —
 * коли обрана компанія зʼявляється учасником/переможцем у щойно
 * синхронізованому тендері (за bid.created_at, а не за датою тендеру),
 * летить окремий email. Дедуплікація через company_watch_alert_log.
 * Банкрутство/припинення (edr_extract, scripts/sync-edr.ts) — окремий
 * миттєвий алерт незалежно від instant/weekly, дедуплікація через
 * company_watches.edr_alert_sent_at (одноразовий незворотний перехід,
 * 2026-09-20).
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
import { tgSendMessage, escapeTgHtml } from "../lib/telegramBot";
import { getUserPlan } from "../lib/getUserPlan";
import { checkUrlNotInternal } from "../lib/ssrfGuard";

const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { realtime: { transport: ws as any } }
);

const RESEND_API_KEY = process.env.RESEND_API_KEY!;
const FROM_EMAIL = process.env.ALERT_FROM_EMAIL ?? "onboarding@resend.dev";
const SITE_URL = process.env.SITE_URL ?? "https://www.tender-intel.com";

// ROADMAP-03: не турбувати алертами про тендери, які Fit Score позначив
// "Ризиковано" (get_fit_score < 35) — замовник закритий і/або шалена
// конкуренція в категорії. Невідомий score (null, бракує даних) пропускаємо
// без фільтра — краще зайвий лист, ніж пропущена можливість.
const MIN_FIT_SCORE = 35;

async function filterByFitScore(tenders: any[]): Promise<any[]> {
  const kept: any[] = [];
  for (const t of tenders) {
    const { data } = await supabase.rpc("get_fit_score", { p_tender_id: t.id });
    const score = data?.[0]?.fit_score;
    if (score == null || score >= MIN_FIT_SCORE) kept.push(t);
  }
  return kept;
}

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

// Telegram-версія того самого списку (2026-09-25, лівер 9) — обмежена
// 10 пунктами (повідомлення в Telegram, не лист, довший список набридає
// в чаті швидше). Лінк іде через /login?redirect=... — /tenders/[id]
// вимагає сесію, а підписник бота МІГ НІКОЛИ не заходити на сайт (флоу
// бота не потребує акаунту), той самий урок, що вже застосований на
// /category і /buyer цієї ж ночі.
function buildTelegramText(title: string, tenders: any[]) {
  const shown = tenders.slice(0, 10);
  const list = shown
    .map((t: any) => {
      const url = `${SITE_URL}/login?mode=signup&redirect=${encodeURIComponent(`/tenders/${t.id}`)}`;
      return `• <b>${escapeTgHtml(t.title)}</b>\n${escapeTgHtml(t.buyers?.name ?? "Невідомий замовник")} · ${escapeTgHtml(formatMoney(t.estimated_value, t.currency))}\n<a href="${url}">Детальніше →</a>`;
    })
    .join("\n\n");
  const more = tenders.length > shown.length ? `\n\n…і ще ${tenders.length - shown.length}, на сайті.` : "";
  return `<b>${escapeTgHtml(title)}</b>\n\n${list}${more}`;
}

// Webhook-доставка (ROADMAP-18, 2026-09-30, Enterprise-only) — той
// самий пайплайн алертів, ще один канал. `text` — щоб спрацювало і як
// Slack Incoming Webhook (рендерить лише поле "text", решту ігнорує),
// і як звичайний JSON для CRM/Zapier/власного інтеграційного сервера
// (повний масив tenders) — одна форма payload'у покриває обидва
// сценарії без визначення типу URL.
async function sendWebhook(url: string, title: string, tenders: any[]) {
  // SSRF-захист — та сама перевірка, що при збереженні в PATCH-роуті
  // (app/api/account/alerts/route.ts), ПОВТОРЕНА тут: DNS для того
  // самого hostname могли змінити вже ПІСЛЯ збереження URL (DNS
  // rebinding) — перевірка лише при save недостатня для запиту, який
  // сервер реально виконає місяцями пізніше й регулярно.
  const check = await checkUrlNotInternal(url);
  if (!check.safe) {
    throw new Error(`Webhook заблоковано (SSRF-захист): ${check.reason}`);
  }

  const payload = {
    event: "new_tenders_matched",
    text: `${title} — ${tenders.length} шт. на TenderIntel`,
    count: tenders.length,
    tenders: tenders.map((t: any) => ({
      id: t.id,
      title: t.title,
      buyer_name: t.buyers?.name ?? null,
      region: t.buyers?.region ?? null,
      estimated_value: t.estimated_value,
      currency: t.currency,
      url: `${SITE_URL}/tenders/${t.id}`,
    })),
  };
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Webhook ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

// Перевіряємо план ЗАРАЗ (не лише на момент, коли вебхук був
// збережений) — якщо юзер downgrade'ivsya з Enterprise, вебхук просто
// мовчки не летить (webhook_url НЕ видаляємо — щоб не губити
// налаштування, якщо людина повернеться на Enterprise).
async function isStillEnterprise(userId: string | null): Promise<boolean> {
  if (!userId) return false;
  const plan = await getUserPlan(supabase, userId);
  return plan === "enterprise";
}

function buildWatchEmailHtml(companyName: string, items: any[]) {
  return `
    <h2>Нова активність: ${companyName}</h2>
    <ul>
      ${items
        .map(
          (i: any) => `
        <li style="margin-bottom:16px;">
          <strong>${i.tender?.title ?? "—"}</strong><br/>
          ${i.tender?.buyers?.name ?? "Невідомий замовник"} · ${i.tender?.buyers?.region ?? "—"}<br/>
          Роль: ${i.is_winner ? "🏆 переможець" : "учасник"}<br/>
          Сума пропозиції: ${formatMoney(i.bid_amount, i.tender?.currency)}
        </li>`
        )
        .join("")}
    </ul>
    <p style="color:#888;font-size:12px;">TenderIntel · стеження за компанією</p>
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
  // cpv_prefix — писав лише Telegram-бот (2026-09-25, лівер 9): CPV_DIVISIONS
  // прив'язані до cpv_code, не до гранулярного "category". Колонка існувала
  // й раніше в схемі, але досі не читалась тут.
  if (sub.cpv_prefix) query = query.like("cpv_code", `${sub.cpv_prefix}%`);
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

async function checkCompanyWatches(instantSince: string): Promise<number> {
  console.log("\n=== Стеження за компаніями ===");

  const { data: watches, error: watchesError } = await supabase
    .from("company_watches")
    .select("id, email, company_id, frequency, last_digest_sent_at, edr_alert_sent_at, debt_alert_sent_at, companies(name, edrpou)")
    .eq("is_active", true);

  if (watchesError) {
    console.error("Помилка завантаження company_watches:", watchesError);
    return 0;
  }
  if (!watches || watches.length === 0) {
    console.log("Немає активних стежень за компаніями.");
    return 0;
  }

  console.log(`Активних стежень: ${watches.length}`);
  let totalSent = 0;

  for (const watch of watches as any[]) {
    const companyName = watch.companies?.name ?? "Невідома компанія";
    const isWeekly = watch.frequency === "weekly";
    console.log(`\n— ${watch.email} стежить за "${companyName}" (${isWeekly ? "тижневий дайджест" : "миттєво"})`);

    // Банкрутство/припинення — окремо від instant/weekly розкладу вище:
    // одноразова важлива подія, а не рутинний дайджест, тому не чекає на
    // тижневий cooldown. edr_alert_sent_at на самому watch — прапорець
    // "уже сповіщено" (перехід у банкрутство/припинення незворотний,
    // повторно перевіряти нема сенсу).
    const edrpou = watch.companies?.edrpou;
    if (edrpou && !watch.edr_alert_sent_at) {
      const { data: edr } = await supabase
        .from("edr_extract")
        .select("is_terminated, bankruptcy_info, termination_info, stan")
        .eq("edrpou", edrpou)
        .maybeSingle();
      if (edr && (edr.is_terminated || edr.bankruptcy_info)) {
        const reason = edr.bankruptcy_info
          ? `у процедурі банкрутства/санації: ${edr.bankruptcy_info}`
          : `припинена/у процесі припинення${edr.termination_info ? ` (${edr.termination_info})` : ""}`;
        console.log(`  ЄДР-сигнал: ${reason}`);
        try {
          await sendEmail(
            watch.email,
            `TenderIntel: "${companyName}" — важлива зміна статусу`,
            `<h2>${companyName}</h2><p>Компанія, за якою ти стежиш, ${reason}.</p><p style="color:#888;font-size:12px;">Джерело: відкритий датасет ЄДР (data.gov.ua).</p>`
          );
          await supabase.from("company_watches").update({ edr_alert_sent_at: new Date().toISOString() }).eq("id", watch.id);
          totalSent++;
        } catch (err) {
          console.error("  Помилка відправки ЄДР-сповіщення:", err);
        }
      }
    }

    // Реєстр боржників (debtor_records, scripts/sync-debtors.ts) — той
    // самий принцип, що ЄДР вище: окремий негайний алерт, дедуплікація
    // через debt_alert_sent_at. Нові борги можуть додаватись і ПІСЛЯ
    // погашення старих, але для v1 — один раз за появу в реєстрі
    // взагалі (як і банкрутство), без відстеження кожного нового
    // провадження окремо.
    if (edrpou && !watch.debt_alert_sent_at) {
      const { data: debts, count } = await supabase
        .from("debtor_records")
        .select("vd_cat", { count: "exact" })
        .eq("edrpou", edrpou)
        .limit(1);
      if (count && count > 0) {
        console.log(`  Реєстр боржників: ${count} проваджень`);
        try {
          await sendEmail(
            watch.email,
            `TenderIntel: "${companyName}" — у Реєстрі боржників`,
            `<h2>${companyName}</h2><p>Компанія, за якою ти стежиш, з'явилась у Єдиному реєстрі боржників (${count} виконавчих проваджень${debts?.[0]?.vd_cat ? `, напр.: ${debts[0].vd_cat}` : ""}).</p><p style="color:#888;font-size:12px;">Джерело: Єдиний реєстр боржників (data.gov.ua, Мін'юст).</p>`
          );
          await supabase.from("company_watches").update({ debt_alert_sent_at: new Date().toISOString() }).eq("id", watch.id);
          totalSent++;
        } catch (err) {
          console.error("  Помилка відправки сповіщення про борги:", err);
        }
      }
    }

    let since = instantSince;
    if (isWeekly) {
      const lastSent = watch.last_digest_sent_at ? new Date(watch.last_digest_sent_at) : null;
      const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
      if (lastSent && lastSent > weekAgo) {
        console.log(`  Ще не минув тиждень з останнього дайджесту (${lastSent.toISOString()}), пропускаю.`);
        continue;
      }
      since = (lastSent ?? weekAgo).toISOString();
    }

    const { data: bids, error: bidsError } = await supabase
      .from("tender_bids")
      .select("tender_id, bid_amount, is_winner, created_at, tenders(title, estimated_value, currency, buyers(name, region))")
      .eq("company_id", watch.company_id)
      .gte("created_at", since);

    if (bidsError) {
      console.error(`  Помилка завантаження ставок:`, bidsError);
      continue;
    }
    if (!bids || bids.length === 0) {
      console.log("  Нової активності немає.");
      if (isWeekly) await supabase.from("company_watches").update({ last_digest_sent_at: new Date().toISOString() }).eq("id", watch.id);
      continue;
    }

    const newOnes: any[] = [];
    for (const b of bids as any[]) {
      const { data: existing } = await supabase
        .from("company_watch_alert_log")
        .select("id")
        .eq("watch_id", watch.id)
        .eq("tender_id", b.tender_id)
        .maybeSingle();
      if (!existing) {
        newOnes.push({ ...b, tender: b.tenders });
      }
    }

    console.log(`  Нових подій: ${newOnes.length}`);
    if (newOnes.length === 0) {
      if (isWeekly) await supabase.from("company_watches").update({ last_digest_sent_at: new Date().toISOString() }).eq("id", watch.id);
      continue;
    }

    const html = buildWatchEmailHtml(companyName, newOnes);
    try {
      await sendEmail(
        watch.email,
        isWeekly ? `TenderIntel: тижневий дайджест — ${companyName}` : `TenderIntel: нова активність — ${companyName}`,
        html
      );
      console.log(`  Надіслано: ${newOnes.length} подій`);
      totalSent++;
      for (const item of newOnes) {
        await supabase.from("company_watch_alert_log").insert({ watch_id: watch.id, tender_id: item.tender_id });
      }
      if (isWeekly) await supabase.from("company_watches").update({ last_digest_sent_at: new Date().toISOString() }).eq("id", watch.id);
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

  console.log("Перевірка алертів...");

  const hoursBack = Number(process.env.ALERT_CHECK_HOURS ?? 24);
  const instantSince = new Date(Date.now() - hoursBack * 60 * 60 * 1000).toISOString();
  console.log(`Вікно для миттєвих алертів: ${hoursBack} год`);

  const { data: subs, error: subsError } = await supabase
    .from("email_subscriptions")
    .select("*")
    .eq("is_active", true);

  if (subsError) throw subsError;

  let totalSent = 0;

  if (!subs || subs.length === 0) {
    console.log("Немає активних підписок на тендери.");
  } else {
    console.log(`Активних підписок: ${subs.length}`);

    for (const sub of subs) {
      const isWeekly = sub.frequency === "weekly";
      console.log(
        `\n— ${sub.email ?? `tg:${sub.telegram_chat_id}`} (${isWeekly ? "тижневий дайджест" : "миттєво"}, категорія=${sub.category ?? sub.cpv_prefix ?? "-"}, регіон=${sub.region ?? "-"})`
      );

      if (isWeekly) {
        const lastSent = sub.last_digest_sent_at ? new Date(sub.last_digest_sent_at) : null;
        const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

        if (lastSent && lastSent > weekAgo) {
          console.log(`  Ще не минув тиждень з останнього дайджесту (${lastSent.toISOString()}), пропускаю.`);
          continue;
        }

        const since = (lastSent ?? weekAgo).toISOString();
        const rawTenders = await fetchMatchingTenders(sub, since);
        const tenders = await filterByFitScore(rawTenders);
        console.log(`  Тендерів за тиждень: ${tenders.length} (з ${rawTenders.length}, відсіяно за Fit Score: ${rawTenders.length - tenders.length})`);

        if (tenders.length === 0) {
          await supabase.from("email_subscriptions").update({ last_digest_sent_at: new Date().toISOString() }).eq("id", sub.id);
          continue;
        }

        try {
          if (sub.email) {
            const html = buildEmailHtml("Твій тижневий дайджест тендерів", tenders);
            await sendEmail(sub.email, `TenderIntel: тижневий дайджест (${tenders.length} тендерів)`, html);
          }
          if (sub.telegram_chat_id) {
            await tgSendMessage(sub.telegram_chat_id, buildTelegramText("📬 Твій тижневий дайджест тендерів", tenders));
          }
          if (sub.webhook_url && (await isStillEnterprise(sub.user_id))) {
            // Окремий try/catch — щоб флакі стороннiй ендпоінт НЕ зупиняв
            // last_digest_sent_at нижче (інакше вже успішно надіслані
            // email/Telegram дублювались би наступного разу лише через
            // збій вебхука, побічної фічі).
            try {
              await sendWebhook(sub.webhook_url, "📬 Твій тижневий дайджест тендерів", tenders);
            } catch (webhookErr) {
              console.error(`  Webhook не доставлено:`, webhookErr);
            }
          }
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
        const rawTenders = await fetchMatchingTenders(sub, instantSince);
        const tenders = await filterByFitScore(rawTenders);
        console.log(`  Знайдено тендерів: ${tenders.length} (з ${rawTenders.length}, відсіяно за Fit Score: ${rawTenders.length - tenders.length})`);
        if (tenders.length === 0) continue;

        const newOnes = await filterUnsent(sub, tenders);
        console.log(`  Ще не надсилались раніше: ${newOnes.length}`);
        if (newOnes.length === 0) continue;

        try {
          if (sub.email) {
            const html = buildEmailHtml("Нові тендери за твоїми критеріями", newOnes);
            await sendEmail(sub.email, `TenderIntel: ${newOnes.length} нових тендерів`, html);
          }
          if (sub.telegram_chat_id) {
            await tgSendMessage(sub.telegram_chat_id, buildTelegramText("🆕 Нові тендери за твоїми критеріями", newOnes));
          }
          if (sub.webhook_url && (await isStillEnterprise(sub.user_id))) {
            try {
              await sendWebhook(sub.webhook_url, "🆕 Нові тендери за твоїми критеріями", newOnes);
            } catch (webhookErr) {
              console.error(`  Webhook не доставлено:`, webhookErr);
            }
          }
          console.log(`  Надіслано: ${newOnes.length} тендерів`);
          totalSent++;
          await logSent(sub, newOnes);
        } catch (err) {
          console.error(`  Помилка відправки:`, err);
        }
      }
    }
  }

  const watchesSent = await checkCompanyWatches(instantSince);
  totalSent += watchesSent;

  console.log(`\nЗавершено. Листів відправлено: ${totalSent}`);
}

main().catch((err) => {
  console.error("Помилка перевірки алертів:", err);
  process.exit(1);
});
