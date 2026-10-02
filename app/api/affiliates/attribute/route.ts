/**
 * app/api/affiliates/attribute/route.ts
 *
 * Фіксує "який партнер привів цього користувача" — викликається клієнтом
 * (app/login/page.tsx, подія SIGNED_IN) з кодом, прочитаним із cookie
 * ti_aff (виставляється на БУДЬ-ЯКІЙ сторінці сайту, app/AffiliateCapture.tsx).
 * Дзеркало app/api/referrals/attribute/route.ts, але для грошової
 * партнерської програми (lib/affiliates.ts), не peer-реферальної.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { attributeAffiliate } from "@/lib/affiliates";

const supabaseAdmin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return NextResponse.json({ error: "Необхідна авторизація" }, { status: 401 });

  const { data: userData } = await supabaseAdmin.auth.getUser(authHeader.slice("Bearer ".length));
  const user = userData?.user;
  if (!user) return NextResponse.json({ error: "Недійсна сесія" }, { status: 401 });

  const { affCode } = await req.json().catch(() => ({ affCode: null }));
  if (!affCode || typeof affCode !== "string") return NextResponse.json({ attributed: false, reason: "no_code" });

  const result = await attributeAffiliate(supabaseAdmin, user.id, affCode);
  return NextResponse.json(result);
}
