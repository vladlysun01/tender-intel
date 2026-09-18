/**
 * app/api/api-leads/route.ts
 *
 * Заявки на Enterprise API з лендінгу — публічна форма, неавтентифікована.
 * Ключ видається вручну через SQL Editor ПІСЛЯ контакту (self-service
 * заплановано пізніше, ROADMAP-05), тому тут просто фіксуємо лід.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabaseAdmin = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export async function POST(req: NextRequest) {
  try {
    const { companyName, contactName, email, expectedVolume, comment, leadType } = await req.json();
    if (!companyName || !contactName || !email) {
      return NextResponse.json({ error: "Заповни назву компанії, контактну особу й email" }, { status: 400 });
    }

    const { error } = await supabaseAdmin.from("api_leads").insert({
      company_name: companyName,
      contact_name: contactName,
      email,
      expected_volume: expectedVolume || null,
      comment: comment || null,
      lead_type: leadType === "enterprise" ? "enterprise" : "api",
    });

    if (error) {
      console.error("api-leads: помилка запису:", error);
      return NextResponse.json({ error: "Внутрішня помилка, спробуй ще раз" }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json({ error: "Некоректний запит" }, { status: 400 });
  }
}
