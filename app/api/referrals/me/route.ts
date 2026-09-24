/**
 * app/api/referrals/me/route.ts
 *
 * Власний реферальний код (генерує при першому зверненні) + скільки
 * друзів приєдналось і скільки з них уже принесли нагороду — для блоку
 * в /account.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getOrCreateReferralCode, referralLinkFor, REFERRAL_REWARD_DAYS } from "@/lib/referrals";

const supabaseAdmin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

export async function GET(req: NextRequest) {
  const authHeader = req.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) return NextResponse.json({ error: "Необхідна авторизація" }, { status: 401 });

  const { data: userData } = await supabaseAdmin.auth.getUser(authHeader.slice("Bearer ".length));
  const user = userData?.user;
  if (!user) return NextResponse.json({ error: "Недійсна сесія" }, { status: 401 });

  const code = await getOrCreateReferralCode(supabaseAdmin, user.id);

  const { count: totalReferred } = await supabaseAdmin
    .from("referrals")
    .select("id", { count: "exact", head: true })
    .eq("referrer_id", user.id);

  const { count: rewarded } = await supabaseAdmin
    .from("referrals")
    .select("id", { count: "exact", head: true })
    .eq("referrer_id", user.id)
    .eq("status", "rewarded");

  return NextResponse.json({
    code,
    link: referralLinkFor(code),
    rewardDays: REFERRAL_REWARD_DAYS,
    totalReferred: totalReferred ?? 0,
    rewarded: rewarded ?? 0,
  });
}
