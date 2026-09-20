/**
 * send-weekly-digest-items.ts
 *
 * Email-частина "Тижневого дайджесту" (digest_items, /account) — за
 * проханням користувача 2026-09-19: пункти, які людина сама додала
 * кнопкою "📋 У дайджест" (тендер/лот/компанія), з увімкненим
 * send_email, летять поштою РАЗ, коли вперше потрапляють у розсилку
 * (email_sent_at IS NULL) — не по розкладу конкретного тижня, а просто
 * "ще не надсилалось". Розрахований на щотижневий запуск cron
 * (.github/workflows/weekly-digest.yml), окремо від check-alerts.ts
 * (той — погодинний, для email_subscriptions/company_watches).
 *
 * Особисті пункти (team_id null) — на email власника. Спільні (team_id
 * задано) — на email КОЖНОГО учасника команди (через
 * auth.admin.getUserById, як і в app/api/team/route.ts — PostgREST не
 * дає прямого доступу до auth.users). Один лист на отримувача,
 * незалежно від того, скільки в нього особистих + спільних пунктів.
 *
 * Для company-пунктів додатково підтягується edr_extract
 * (scripts/sync-edr.ts) — якщо компанія збанкрутіла чи припинилась,
 * у пункт дайджесту додається попередження (2026-09-20).
 *
 * Запуск: npm run send-weekly-digest
 */

import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";

const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  realtime: { transport: ws as any },
});

const RESEND_API_KEY = process.env.RESEND_API_KEY!;
const FROM_EMAIL = process.env.ALERT_FROM_EMAIL ?? "onboarding@resend.dev";
const SITE_URL = process.env.SITE_URL ?? "https://tender-intel-blue.vercel.app";

const ENTITY_LABEL: Record<string, string> = { tender: "Тендер", sale_lot: "Лот продажу", company: "Компанія" };

async function sendEmail(to: string, subject: string, html: string) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM_EMAIL, to, subject, html }),
  });
  if (!res.ok) throw new Error(`Resend помилка ${res.status}: ${await res.text()}`);
}

function entityHref(entityType: string, entityId: string): string {
  if (entityType === "tender") return `${SITE_URL}/tenders/${entityId}`;
  if (entityType === "sale_lot") return `${SITE_URL}/sales/${entityId}`;
  return `${SITE_URL}/companies/${entityId}`;
}

function buildDigestHtml(
  items: { entity_type: string; title: string; href: string; note: string | null; edrWarning?: string | null }[]
): string {
  return `
    <h2>Твій тижневий дайджест TenderIntel</h2>
    <ul>
      ${items
        .map(
          (i) => `
        <li style="margin-bottom:16px;">
          <span style="color:#888;font-size:12px;text-transform:uppercase;">${ENTITY_LABEL[i.entity_type] ?? i.entity_type}</span><br/>
          <a href="${i.href}"><strong>${i.title}</strong></a>
          ${i.note ? `<br/><span style="color:#555;">📝 ${i.note}</span>` : ""}
          ${i.edrWarning ? `<br/><span style="color:#8A1F1F;">🛑 ${i.edrWarning}</span>` : ""}
        </li>`
        )
        .join("")}
    </ul>
    <p style="color:#888;font-size:12px;">TenderIntel · твій особистий дайджест з /account</p>
  `;
}

async function main() {
  if (!RESEND_API_KEY) {
    console.error("Відсутній RESEND_API_KEY у .env.");
    process.exit(1);
  }

  console.log("Збираю ще не надіслані пункти тижневого дайджесту...");

  const { data: pending, error } = await supabase
    .from("digest_items")
    .select("id, user_id, team_id, entity_type, entity_id, note")
    .eq("send_email", true)
    .is("email_sent_at", null);

  if (error) throw error;
  if (!pending || pending.length === 0) {
    console.log("Немає нових пунктів для розсилки.");
    return;
  }
  console.log(`Пунктів для розсилки: ${pending.length}`);

  // Тайтли — трьома пакетними запитами (той самий підхід, що DigestSection.tsx).
  const idsByType: Record<string, string[]> = { tender: [], sale_lot: [], company: [] };
  for (const p of pending) idsByType[p.entity_type]?.push(p.entity_id);

  const titleById: Record<string, string> = {};
  // Банкрутство/припинення — для company-пунктів дайджесту (запит
  // користувача 2026-09-20: "якщо компанія збанкрутіла" — той самий
  // edr_extract, що вже показуємо на сторінці компанії).
  const edrWarningByCompanyId: Record<string, string> = {};
  if (idsByType.tender.length > 0) {
    const { data } = await supabase.from("tenders").select("id, title").in("id", idsByType.tender);
    for (const t of data ?? []) titleById[`tender:${t.id}`] = t.title;
  }
  if (idsByType.sale_lot.length > 0) {
    const { data } = await supabase.from("sale_lots").select("id, title").in("id", idsByType.sale_lot);
    for (const l of data ?? []) titleById[`sale_lot:${l.id}`] = l.title;
  }
  if (idsByType.company.length > 0) {
    const { data: companies } = await supabase.from("companies").select("id, name, edrpou").in("id", idsByType.company);
    for (const c of companies ?? []) titleById[`company:${c.id}`] = c.name;

    const edrpous = (companies ?? []).map((c) => c.edrpou).filter(Boolean);
    if (edrpous.length > 0) {
      const { data: edrRows } = await supabase
        .from("edr_extract")
        .select("edrpou, is_terminated, bankruptcy_info, termination_info")
        .in("edrpou", edrpous);
      const edrByEdrpou: Record<string, any> = {};
      for (const e of edrRows ?? []) edrByEdrpou[e.edrpou] = e;
      for (const c of companies ?? []) {
        const edr = edrByEdrpou[c.edrpou];
        if (!edr) continue;
        if (edr.bankruptcy_info) edrWarningByCompanyId[c.id] = `У процедурі банкрутства/санації: ${edr.bankruptcy_info}`;
        else if (edr.is_terminated) edrWarningByCompanyId[c.id] = `Припинена/у процесі припинення${edr.termination_info ? ` (${edr.termination_info})` : ""}.`;
      }

      // Реєстр боржників (debtor_records, scripts/sync-debtors.ts) — та
      // сама ідея, третє незалежне джерело поруч з ЄДР.
      const { data: debtCounts } = await supabase.from("debtor_records").select("edrpou").in("edrpou", edrpous);
      const debtCountByEdrpou: Record<string, number> = {};
      for (const d of debtCounts ?? []) debtCountByEdrpou[d.edrpou] = (debtCountByEdrpou[d.edrpou] ?? 0) + 1;
      for (const c of companies ?? []) {
        const n = debtCountByEdrpou[c.edrpou];
        if (!n) continue;
        const note = `У Реєстрі боржників (${n} виконавч${n === 1 ? "е провадження" : "их проваджень"}).`;
        edrWarningByCompanyId[c.id] = edrWarningByCompanyId[c.id] ? `${edrWarningByCompanyId[c.id]} ${note}` : note;
      }
    }
  }

  // Email власника (кеш, щоб не бити auth.admin.getUserById по 5 разів
  // на того самого користувача).
  const emailByUserId = new Map<string, string | null>();
  async function resolveEmail(userId: string): Promise<string | null> {
    if (emailByUserId.has(userId)) return emailByUserId.get(userId)!;
    const { data } = await supabase.auth.admin.getUserById(userId);
    const email = data?.user?.email ?? null;
    emailByUserId.set(userId, email);
    return email;
  }

  // team_id -> [user_id учасників], для спільних пунктів.
  const teamMembersCache = new Map<string, string[]>();
  async function resolveTeamMembers(teamId: string): Promise<string[]> {
    if (teamMembersCache.has(teamId)) return teamMembersCache.get(teamId)!;
    const { data } = await supabase.from("team_members").select("user_id").eq("team_id", teamId);
    const ids = (data ?? []).map((m) => m.user_id);
    teamMembersCache.set(teamId, ids);
    return ids;
  }

  type ItemForEmail = { entity_type: string; title: string; href: string; note: string | null; edrWarning?: string | null };
  const itemsByRecipient = new Map<string, ItemForEmail[]>();
  const sentItemIds: string[] = [];

  for (const p of pending) {
    const title = titleById[`${p.entity_type}:${p.entity_id}`];
    if (!title) {
      // Об'єкт видалено/недоступний з бази — позначаємо надісланим, щоб
      // не намагатись знову щотижня, але нікуди не додаємо.
      sentItemIds.push(p.id);
      continue;
    }
    const itemForEmail: ItemForEmail = {
      entity_type: p.entity_type,
      title,
      href: entityHref(p.entity_type, p.entity_id),
      note: p.note,
      edrWarning: p.entity_type === "company" ? edrWarningByCompanyId[p.entity_id] : undefined,
    };

    const recipientUserIds = p.team_id ? await resolveTeamMembers(p.team_id) : [p.user_id];
    let addedToAnyone = false;
    for (const uid of recipientUserIds) {
      const email = await resolveEmail(uid);
      if (!email) continue;
      addedToAnyone = true;
      const list = itemsByRecipient.get(email) ?? [];
      list.push(itemForEmail);
      itemsByRecipient.set(email, list);
    }
    if (addedToAnyone) sentItemIds.push(p.id);
  }

  console.log(`Отримувачів: ${itemsByRecipient.size}`);
  let totalSent = 0;
  for (const [email, items] of itemsByRecipient) {
    try {
      await sendEmail(email, `TenderIntel: тижневий дайджест (${items.length})`, buildDigestHtml(items));
      console.log(`  Надіслано ${email}: ${items.length} пунктів`);
      totalSent++;
    } catch (err) {
      console.error(`  Помилка відправки ${email}:`, err);
    }
  }

  if (sentItemIds.length > 0) {
    await supabase.from("digest_items").update({ email_sent_at: new Date().toISOString() }).in("id", sentItemIds);
  }

  console.log(`Завершено. Листів надіслано: ${totalSent}, пунктів позначено надісланими: ${sentItemIds.length}`);
}

main().catch((err) => {
  console.error("Помилка розсилки тижневого дайджесту:", err);
  process.exit(1);
});
