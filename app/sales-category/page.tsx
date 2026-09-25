/**
 * app/sales-category/page.tsx
 *
 * Programmatic SEO, двійник /category для Prozorro.Продажі (лівер 7,
 * нічна сесія 25.09) — увесь розділ /sales живе за логіном (нуль
 * органічного трафіку туди), а класифікація на 13 категорій уже
 * існує (sale_method_category(), sale_category_stats) — той самий
 * "категорійний" SEO-патерн, що вже довів себе на тендерному боці.
 *
 * ISR (не "use client") — публічна, індексована сторінка.
 */

import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";
import { SALE_CATEGORIES } from "@/lib/saleCategories";

export const revalidate = 21600; // 6 год

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  realtime: { transport: ws as any },
});

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";

export const metadata: Metadata = {
  title: "Категорії Prozorro.Продажі",
  description:
    "Усі категорії аукціонів Prozorro.Продажі з кількістю лотів у кожній — оренда й продаж майна, приватизація, банкрутство, арештовані земельні ділянки. Знайди свою сферу й перейди до реальних лотів.",
  alternates: { canonical: "/sales-category" },
};

async function getCounts(): Promise<Record<string, { total: number; active: number }>> {
  const { data } = await supabase.rpc("get_distinct_selling_methods");
  const map: Record<string, { total: number; active: number }> = {};
  (data ?? []).forEach((row: any) => {
    map[row.selling_method] = { total: Number(row.lot_count), active: Number(row.active_count) };
  });
  return map;
}

export default async function SalesCategoryHubPage() {
  const counts = await getCounts();

  const categories = SALE_CATEGORIES.map((c) => ({ ...c, total: counts[c.code]?.total ?? 0, active: counts[c.code]?.active ?? 0 }))
    .filter((c) => c.total > 0)
    .sort((a, b) => b.total - a.total);

  return (
    <div className="page-pad" style={{ maxWidth: 1000, margin: "0 auto", padding: "60px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Tender Intel · Prozorro.Продажі · категорії
      </div>
      <h1 style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(28px, 4vw, 40px)", marginBottom: 16 }}>
        Аукціони Prozorro.Продажі за категоріями
      </h1>
      <p style={{ color: MUTED, fontSize: 15.5, maxWidth: 640, marginBottom: 40, lineHeight: 1.6 }}>
        {categories.reduce((sum, c) => sum + c.total, 0).toLocaleString("uk-UA")} лотів у базі, розподілені за{" "}
        {categories.length} категоріями — оренда й продаж майна, приватизація, арештовані земельні ділянки,
        банкрутство.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 12 }}>
        {categories.map((c) => (
          <Link
            key={c.code}
            href={`/sales-category/${c.code}`}
            style={{
              display: "block",
              border: `1px solid ${LINE}`,
              borderRadius: 12,
              padding: "18px 20px",
              textDecoration: "none",
              color: "#1C1B1A",
            }}
          >
            <div style={{ fontWeight: 500, fontSize: 14.5, marginBottom: 6 }}>{c.label}</div>
            <div style={{ color: MUTED, fontSize: 13 }}>
              {c.total.toLocaleString("uk-UA")} лотів{c.active > 0 ? ` · ${c.active.toLocaleString("uk-UA")} активних` : ""}
            </div>
          </Link>
        ))}
      </div>

      <div style={{ marginTop: 40, paddingTop: 24, borderTop: `1px solid ${LINE}`, fontSize: 13.5, color: MUTED }}>
        Шукаєш держзакупівлі, а не аукціони? Дивись{" "}
        <Link href="/category" style={{ color: GREEN }}>категорії тендерів Prozorro →</Link>
      </div>
    </div>
  );
}
