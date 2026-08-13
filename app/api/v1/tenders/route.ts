/**
 * app/api/v1/tenders/route.ts
 *
 * Публічний REST API для клієнтів преміум-тарифу — дозволяє тягнути
 * дані тендерів у власні системи (CRM, внутрішні дашборди тощо).
 *
 * Авторизація: заголовок x-api-key, ключі видаються вручну через
 * таблицю api_keys (поки нема self-service білінгу).
 *
 * Приклад запиту:
 *   curl -H "x-api-key: ТВІЙ_КЛЮЧ" \
 *     "https://твій-домен/api/v1/tenders?category=Шини&min_value=100000&limit=50"
 *
 * Параметри:
 *   category   — точна назва категорії (опційно)
 *   region     — регіон замовника (опційно)
 *   min_value  — мінімальна очікувана вартість (опційно)
 *   limit      — кількість записів, максимум 200 (типово 50)
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function GET(req: NextRequest) {
  const apiKey = req.headers.get("x-api-key");

  if (!apiKey) {
    return NextResponse.json({ error: "Відсутній заголовок x-api-key" }, { status: 401 });
  }

  const { data: keyRecord, error: keyError } = await supabaseAdmin
    .from("api_keys")
    .select("id, client_name, is_active")
    .eq("key", apiKey)
    .maybeSingle();

  if (keyError || !keyRecord || !keyRecord.is_active) {
    return NextResponse.json({ error: "Невалідний або неактивний API-ключ" }, { status: 403 });
  }

  // Оновлюємо лічильник використання — знадобиться для лімітів по тарифах пізніше
  await supabaseAdmin
    .from("api_keys")
    .update({ last_used_at: new Date().toISOString(), requests_count: (keyRecord as any).requests_count + 1 })
    .eq("id", keyRecord.id);

  const { searchParams } = new URL(req.url);
  const category = searchParams.get("category");
  const region = searchParams.get("region");
  const minValue = searchParams.get("min_value");
  const limit = Math.min(Number(searchParams.get("limit") ?? 50), 200);

  let query = supabaseAdmin
    .from("tenders")
    .select("id, title, category, cpv_code, estimated_value, currency, status, date_published, deadline, buyers(name, region, edrpou)")
    .order("date_published", { ascending: false })
    .limit(limit);

  if (category) query = query.eq("category", category);
  if (minValue) query = query.gte("estimated_value", Number(minValue));

  const { data, error } = await query;

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const filtered = region
    ? (data ?? []).filter((t: any) => t.buyers?.region === region)
    : data ?? [];

  return NextResponse.json({
    client: keyRecord.client_name,
    count: filtered.length,
    data: filtered,
  });
}
