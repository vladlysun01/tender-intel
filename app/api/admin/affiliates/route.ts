/**
 * app/api/admin/affiliates/route.ts
 *
 * GET — список партнерів з агрегатами (скільки привели, скільки винні/
 * вже виплатили). POST — додати нового партнера (генерує код, якщо не
 * заданий вручну). Той самий патерн requireAdmin, що й /api/admin/articles.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/admin";

const supabaseAdmin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

// Без 0/O/1/I (легко сплутати на письмі), той самий алфавіт, що й
// lib/referrals.ts — але коротший код, бо партнери самі вставлятимуть
// посилання у свій контент вручну, не диктуючи код голосом.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function slugifyName(name: string): string {
  const translit: Record<string, string> = {
    а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e", є: "ie", ж: "zh", з: "z",
    и: "y", і: "i", ї: "i", й: "i", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p",
    р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh",
    щ: "shch", ь: "", ю: "iu", я: "ia",
  };
  return name
    .toLowerCase()
    .split("")
    .map((ch) => translit[ch] ?? ch)
    .join("")
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 16);
}

function randomSuffix(): string {
  let s = "";
  for (let i = 0; i < 4; i++) s += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return s;
}

const SITE_URL = process.env.SITE_URL ?? "https://www.tender-intel.com";

export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.ok === false) return auth.response;

  const { data: affiliates, error } = await supabaseAdmin
    .from("affiliates")
    .select("*")
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const { data: commissions } = await supabaseAdmin
    .from("affiliate_commissions")
    .select("affiliate_id, commission_amount, status");

  const { data: attributions } = await supabaseAdmin
    .from("affiliate_attributions")
    .select("affiliate_id");

  const result = (affiliates ?? []).map((a) => {
    const rows = (commissions ?? []).filter((c) => c.affiliate_id === a.id);
    const pending = rows.filter((c) => c.status === "pending").reduce((s, c) => s + Number(c.commission_amount), 0);
    const paid = rows.filter((c) => c.status === "paid").reduce((s, c) => s + Number(c.commission_amount), 0);
    const referred = (attributions ?? []).filter((at) => at.affiliate_id === a.id).length;
    return {
      ...a,
      link: `${SITE_URL}/?aff=${a.code}`,
      referredCount: referred,
      pendingCommission: Math.round(pending * 100) / 100,
      paidCommission: Math.round(paid * 100) / 100,
    };
  });

  return NextResponse.json({ affiliates: result });
}

export async function POST(req: NextRequest) {
  const auth = await requireAdmin(req);
  if (auth.ok === false) return auth.response;

  const body = await req.json().catch(() => ({}));
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return NextResponse.json({ error: "Вкажи назву партнера" }, { status: 400 });

  const commissionPct = typeof body.commissionPct === "number" ? body.commissionPct : 25;
  const commissionMonths = typeof body.commissionMonths === "number" ? body.commissionMonths : null;
  const contactEmail = typeof body.contactEmail === "string" ? body.contactEmail.trim() || null : null;
  const notes = typeof body.notes === "string" ? body.notes.trim() || null : null;

  const baseSlug = slugifyName(name) || "partner";
  let code = typeof body.code === "string" && body.code.trim() ? body.code.trim() : `${baseSlug}${randomSuffix()}`;

  for (let attempt = 0; attempt < 5; attempt++) {
    const { data, error } = await supabaseAdmin
      .from("affiliates")
      .insert({ name, code, commission_pct: commissionPct, commission_months: commissionMonths, contact_email: contactEmail, notes })
      .select("*")
      .single();
    if (!error) return NextResponse.json({ affiliate: { ...data, link: `${SITE_URL}/?aff=${data.code}` } });
    if (error.code === "23505") {
      // Код уже зайнятий — додаємо інший суфікс і пробуємо ще раз.
      code = `${baseSlug}${randomSuffix()}`;
      continue;
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ error: "Не вдалось згенерувати унікальний код" }, { status: 500 });
}
