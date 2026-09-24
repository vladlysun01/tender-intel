/**
 * app/api/referrals/attribute/route.ts
 *
 * Фіксує "хто кого запросив" — викликається клієнтом (app/login/page.tsx,
 * подія SIGNED_IN) з кодом, прочитаним із cookie ti_ref (виставляється на
 * лендінгу при переході за ?ref=). Той самий підхід, що й TeacherPlan
 * (/api/referrals/attribute), лише tender-intel не має окремого
 * серверного /callback для Google — тут єдина точка для ВСІХ способів
 * входу (Google, email), бо onAuthStateChange('SIGNED_IN') ловить обидва.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { attributeReferral } from "@/lib/referrals";

const supabaseAdmin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

export async function POST(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return NextResponse.json({ error: "Необхідна авторизація" }, { status: 401 });

  const { data: userData } = await supabaseAdmin.auth.getUser(authHeader.slice("Bearer ".length));
  const user = userData?.user;
  if (!user) return NextResponse.json({ error: "Недійсна сесія" }, { status: 401 });

  const { refCode } = await req.json().catch(() => ({ refCode: null }));
  if (!refCode || typeof refCode !== "string") return NextResponse.json({ attributed: false, reason: "no_code" });

  const result = await attributeReferral(supabaseAdmin, user.id, refCode);
  return NextResponse.json(result);
}
