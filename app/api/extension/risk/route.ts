/**
 * app/api/extension/risk/route.ts
 *
 * Легкий публічний ендпоінт для Chrome-розширення TenderIntel (бейдж на
 * сторінках prozorro.gov.ua) — запит користувача 2026-09-21. НЕ через
 * платний X-API-Key (lib/apiAuth.ts) — той ключ у публічному розширенні
 * міг би дістати будь-хто й зловживати платним Enterprise-лімітом.
 *
 * Дані тут — той самий підсумок ризик-сигналів, що й так відкрито видно
 * на /companies/[id] без логіну (сторінка розблокована для індексації
 * 2026-09-19) — тобто цей ендпоінт не розкриває нічого нового, лише
 * зручніший доступ для розширення. X-Extension-Version — не справжня
 * авторизація, просто дешевий фільтр від випадкового автоматизованого
 * скрапінгу; якщо зловживання стане реальною проблемою — тоді вже
 * повноцінний рейт-ліміт по IP.
 *
 * GET /api/extension/risk?edrpou=12345678
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";

const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  realtime: { transport: ws as any },
});

const SITE_URL = process.env.SITE_URL ?? "https://www.tender-intel.com";

// CORS — розширення технічно не потребує цього завдяки host_permissions
// у manifest.json, але додаємо для сумісності (background service worker
// різних браузерів по-різному суворі до цього).
const CORS_HEADERS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET" };

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(req: NextRequest) {
  const edrpou = req.nextUrl.searchParams.get("edrpou")?.trim();
  if (!edrpou || !/^\d{8,10}$/.test(edrpou)) {
    return NextResponse.json({ error: "Невірний або відсутній edrpou" }, { status: 400, headers: CORS_HEADERS });
  }

  const { data: company } = await supabase
    .from("companies")
    .select("id, name, total_wins, total_bids")
    .eq("edrpou", edrpou)
    .maybeSingle();

  if (!company) {
    return NextResponse.json({ found: false }, { headers: CORS_HEADERS });
  }

  const [{ data: risk }, { data: edr }, { count: debtCount }] = await Promise.all([
    supabase.rpc("get_company_risk_signals", { p_company_id: company.id }),
    supabase.from("edr_extract").select("is_terminated, bankruptcy_info, termination_info").eq("edrpou", edrpou).maybeSingle(),
    supabase.from("debtor_records").select("*", { count: "exact", head: true }).eq("edrpou", edrpou),
  ]);

  const r = risk?.[0];
  const flags: string[] = [];
  if (edr?.bankruptcy_info) flags.push("🛑 Відкрита справа про банкрутство/санацію");
  else if (edr?.is_terminated) flags.push("🛑 Компанія припинена/у процесі припинення");
  if (debtCount && debtCount > 0) flags.push(`🛑 У реєстрі боржників (${debtCount})`);
  if (r?.sole_bidder_win_pct != null && r.sole_bidder_win_pct >= 50 && (r.sole_bidder_wins ?? 0) >= 3) {
    flags.push(`⚑ ${r.sole_bidder_win_pct}% перемог — як єдиний учасник тендеру`);
  }
  if (r?.shared_address_count != null && r.shared_address_count >= 2) {
    flags.push(`⚑ Спільна адреса реєстрації ще з ${r.shared_address_count} компаніями`);
  }

  return NextResponse.json(
    {
      found: true,
      name: company.name,
      totalWins: company.total_wins,
      totalBids: company.total_bids,
      flags,
      // Через /login?redirect=... а не напряму на /companies/[id] — запит
      // користувача 2026-09-21: трафік із розширення (гарячий, вже
      // зацікавлений відвідувач) веде на реєстрацію, а вже ПІСЛЯ неї
      // (Google чи підтвердження email) людину повертає саме на це
      // досьє, а не на загальний дашборд. /login сам мовчки пропускає
      // вперед, якщо людина вже залогінена.
      dossierUrl: `${SITE_URL}/login?mode=signup&redirect=${encodeURIComponent(`/companies/${company.id}`)}`,
    },
    { headers: CORS_HEADERS }
  );
}
