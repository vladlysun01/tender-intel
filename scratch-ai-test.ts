import "dotenv/config";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";

const SITE = "https://tender-intel-blue.vercel.app";
const TENDER_ID = "d1890057837f4111ab568d6863c3ba19";
const LOT_ID = "6670de665122f1ab4363cb07";

async function main() {
  const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    realtime: { transport: ws as any },
  });
  const testEmail = "steam13antichrist13@gmail.com";
  const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({ type: "magiclink", email: testEmail });
  if (linkErr) throw linkErr;
  const tokenHash = (linkData.properties as any).hashed_token;
  const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    realtime: { transport: ws as any },
  });
  const { data: sessionData, error: verifyErr } = await anon.auth.verifyOtp({ type: "email", token_hash: tokenHash });
  if (verifyErr) throw verifyErr;
  const token = sessionData.session!.access_token;
  console.log("Сесію отримано.\n");

  async function test(label: string, url: string, body: any) {
    console.log(`=== ${label} ===`);
    const started = Date.now();
    try {
      const res = await fetch(`${SITE}${url}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const ms = Date.now() - started;
      const json = await res.json().catch(() => null);
      console.log(`  status: ${res.status} (${ms}ms)`);
      if (res.ok) {
        console.log("  ✓ OK. Preview:", JSON.stringify(json).slice(0, 400));
      } else {
        console.log("  ✗ ПОМИЛКА:", JSON.stringify(json).slice(0, 500));
      }
    } catch (e: any) {
      console.log("  ✗ ВИНЯТОК:", e.message);
    }
    console.log();
  }

  await test("1. AI-чернетка заявки (generate-draft)", "/api/generate-draft", { tenderId: TENDER_ID });
  await test("2. AI-аналіз документів тендеру (analyze-documents)", "/api/analyze-documents", { tenderId: TENDER_ID, force: true });
  await test("3. AI-чат по тендеру (tender-chat)", "/api/tender-chat", { tenderId: TENDER_ID, message: "Які основні вимоги до учасника цього тендеру?" });
  await test("4. AI-чат по лоту Продажів (sale-lot-chat)", "/api/sale-lot-chat", { lotId: LOT_ID, message: "Розкажи коротко про цей лот" });
  await test("5. AI-аналіз документів лота (analyze-sale-documents)", "/api/analyze-sale-documents", { lotId: LOT_ID, force: true });

  console.log("Готово.");
}
main().catch((e) => { console.error("ЗАГАЛЬНА ПОМИЛКА:", e); process.exit(1); });
