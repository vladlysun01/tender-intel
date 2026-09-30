/**
 * app/api/account/alerts/route.ts
 *
 * Зведений список email-сповіщень користувача в кабінеті — раніше
 * налаштувавши фільтр-алерт на /dashboard чи /sales, людина не мала де
 * побачити чи прибрати ці підписки, доводилось пам'ятати вручну
 * (2026-09-19, аудит /account). email_subscriptions, sale_lot_subscriptions
 * і sale_watches навмисно мають RLS ВИМКНЕНО (лише публічний INSERT, без
 * SELECT-гранту — конвенція проєкту для анонімних форм підписки), тож
 * прочитати "мої" рядки звідти можна лише сервером через service role,
 * звіряючи з РЕАЛЬНИМ email із сесії (не з того, що прийшло в тілі
 * запиту — інакше будь-хто міг би підставити чужий email і побачити чужі
 * підписки). company_watches вже має власну RLS-політику, але для
 * єдиного місця логіки читаємо звідси теж.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getUserPlan } from "@/lib/getUserPlan";
import { checkUrlNotInternal } from "@/lib/ssrfGuard";

const supabaseAdmin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

const TABLES = ["email_subscriptions", "sale_lot_subscriptions", "sale_watches", "company_watches"] as const;
type TableName = (typeof TABLES)[number];

async function requireUser(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return null;
  const { data } = await supabaseAdmin.auth.getUser(authHeader.slice("Bearer ".length));
  return data?.user ?? null;
}

export async function GET(req: NextRequest) {
  const user = await requireUser(req);
  if (!user) return NextResponse.json({ error: "Потрібно увійти в акаунт" }, { status: 401 });
  const email = user.email;

  const [tenderAlerts, saleLotAlerts, companyWatchesByEmail, companyWatchesByUser] = await Promise.all([
    email
      ? supabaseAdmin
          .from("email_subscriptions")
          .select("id, category, region, min_value, frequency, is_active, created_at, webhook_url")
          .eq("email", email)
      : Promise.resolve({ data: [] }),
    email
      ? supabaseAdmin
          .from("sale_lot_subscriptions")
          .select("id, selling_method, region, min_value, max_value, frequency, is_active, created_at")
          .eq("email", email)
      : Promise.resolve({ data: [] }),
    email
      ? supabaseAdmin
          .from("sale_watches")
          .select("id, edrpou, entity_name, frequency, is_active, created_at")
          .eq("email", email)
      : Promise.resolve({ data: [] }),
    supabaseAdmin
      .from("company_watches")
      .select("id, company_id, frequency, is_active, created_at, companies(name)")
      .eq("user_id", user.id),
  ]);

  return NextResponse.json({
    tenderAlerts: tenderAlerts.data ?? [],
    saleLotAlerts: saleLotAlerts.data ?? [],
    saleCompanyWatches: companyWatchesByEmail.data ?? [],
    companyWatches: companyWatchesByUser.data ?? [],
  });
}

export async function DELETE(req: NextRequest) {
  const user = await requireUser(req);
  if (!user) return NextResponse.json({ error: "Потрібно увійти в акаунт" }, { status: 401 });

  const { table, id } = await req.json().catch(() => ({}));
  if (!TABLES.includes(table) || !id) {
    return NextResponse.json({ error: "Некоректний запит" }, { status: 400 });
  }
  const t = table as TableName;

  // Видаляємо ЛИШЕ рядок, що дійсно належить цьому користувачу — за email
  // (три таблиці без user_id) чи user_id (company_watches). Без цього
  // подвійного звіряння id, вгаданий чи підглянутий деінде, дав би
  // видалити чужий алерт.
  const query =
    t === "company_watches"
      ? supabaseAdmin.from(t).delete().eq("id", id).eq("user_id", user.id)
      : supabaseAdmin.from(t).delete().eq("id", id).eq("email", user.email ?? "__no_email__");

  const { error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}

// ROADMAP-18 (2026-09-30) — webhook-доставка алертів, Enterprise-only.
// Лише для email_subscriptions (tender-алерти) — саме ті вже шлються
// через scripts/check-alerts.ts, той самий пайплайн, ще один канал.
export async function PATCH(req: NextRequest) {
  const user = await requireUser(req);
  if (!user) return NextResponse.json({ error: "Потрібно увійти в акаунт" }, { status: 401 });

  const { id, webhook_url } = await req.json().catch(() => ({}));
  if (!id) return NextResponse.json({ error: "Некоректний запит" }, { status: 400 });

  // Порожній рядок/null — це "вимкнути вебхук", дозволено на будь-якому
  // тарифі (не хочемо блокувати ВИМИКАННЯ вже налаштованого вебхука,
  // якщо хтось тим часом downgrade'ivsya).
  if (webhook_url) {
    const plan = await getUserPlan(supabaseAdmin, user.id);
    if (plan !== "enterprise") {
      return NextResponse.json({ error: "Webhook-сповіщення доступні лише на тарифі Enterprise" }, { status: 403 });
    }
    // SSRF-захист (2026-09-30, знайдено власним пентестом): резолвить
    // hostname і забороняє приватні/внутрішні адреси, не лише перевіряє
    // протокол. Та сама перевірка ПОВТОРЮЄТЬСЯ в scripts/check-alerts.ts
    // безпосередньо перед запитом — DNS могли змінити вже ПІСЛЯ
    // збереження тут, одної перевірки при save недостатньо.
    const check = await checkUrlNotInternal(webhook_url);
    if (check.safe === false) {
      return NextResponse.json({ error: check.reason }, { status: 400 });
    }
  }

  // Той самий патерн звірення власності, що в DELETE вище — email, не id.
  const { error } = await supabaseAdmin
    .from("email_subscriptions")
    .update({ webhook_url: webhook_url || null, user_id: user.id })
    .eq("id", id)
    .eq("email", user.email ?? "__no_email__");

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ success: true });
}
