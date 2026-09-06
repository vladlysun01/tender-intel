/**
 * lib/apiAuth.ts
 *
 * ROADMAP-05: авторизація для публічного API (/api/v1/*) через заголовок
 * X-API-Key проти таблиці api_keys (видаються вручну через SQL Editor,
 * див. коментар у supabase/migrations — self-service підключимо пізніше).
 *
 * Денний ліміт запитів рахується по api_request_log (ковзне вікно 24 год),
 * а не по requests_count в api_keys — те поле лишається лічильником
 * ЗАГАЛОМ для показу клієнту, не для рейт-ліміту.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const TIER_DAILY_LIMITS: Record<string, number> = {
  basic: 200,
  pro: 2000,
  enterprise: 100000, // фактично без ліміту, але не безмежно — захист від збою на боці клієнта
};

export type ApiKeyRecord = {
  id: string;
  key: string;
  client_name: string;
  tier: string;
  is_active: boolean;
  requests_count: number;
};

export type AuthResult = { ok: true; apiKey: ApiKeyRecord } | { ok: false; response: NextResponse };

export async function authenticateApiKey(req: NextRequest): Promise<AuthResult> {
  const key = req.headers.get("x-api-key");
  if (!key) {
    return { ok: false, response: NextResponse.json({ error: "Відсутній заголовок X-API-Key" }, { status: 401 }) };
  }

  const { data: apiKey } = await supabaseAdmin
    .from("api_keys")
    .select("id, key, client_name, tier, is_active, requests_count")
    .eq("key", key)
    .eq("is_active", true)
    .maybeSingle();

  if (!apiKey) {
    return { ok: false, response: NextResponse.json({ error: "Недійсний або неактивний API-ключ" }, { status: 401 }) };
  }

  const limit = TIER_DAILY_LIMITS[apiKey.tier] ?? TIER_DAILY_LIMITS.basic;
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await supabaseAdmin
    .from("api_request_log")
    .select("id", { count: "exact", head: true })
    .eq("api_key_id", apiKey.id)
    .gte("created_at", since);

  if ((count ?? 0) >= limit) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: `Досягнуто денний ліміт ${limit} запитів для тарифу "${apiKey.tier}"` },
        { status: 429 }
      ),
    };
  }

  // Не блокуємо відповідь на цих двох записах — рахунок ведеться "best effort"
  await supabaseAdmin.from("api_request_log").insert({ api_key_id: apiKey.id });
  await supabaseAdmin
    .from("api_keys")
    .update({ requests_count: apiKey.requests_count + 1, last_used_at: new Date().toISOString() })
    .eq("id", apiKey.id);

  return { ok: true, apiKey: apiKey as ApiKeyRecord };
}

export { supabaseAdmin as apiSupabaseAdmin };
