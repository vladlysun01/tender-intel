/**
 * app/category/page.tsx
 *
 * Programmatic SEO, крок 1 (2026-09-25, Фаза 5 роадмапи "1000 підписок
 * Pro/міс" — лідер росту №1, найдешевший канал по CAC). Хаб-сторінка з
 * усіма категоріями (CPV-дивізіями) і реальною кількістю тендерів у
 * кожній — той самий "категорійний" SEO-патерн, що в job-бордів/
 * маркетплейсів, і той самий довідник CPV_DIVISIONS, що вже живить
 * Chrome-розширення й "Критерії пошуку" в ЛК (не вигаданий з нуля).
 *
 * ISR (не "use client") — публічна, індексована сторінка, дані
 * оновлюються раз на кілька годин, а не за кожним запитом.
 */

import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";
import { CPV_DIVISIONS } from "@/lib/cpvDivisions";

export const revalidate = 21600; // 6 год — категорії не мінливі щохвилини

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  realtime: { transport: ws as any },
});

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";

export const metadata: Metadata = {
  title: "Категорії тендерів Prozorro",
  description:
    "Усі категорії державних закупівель Prozorro з кількістю тендерів у кожній — від будівельних робіт до медичного обладнання. Знайди свою сферу й перейди до реальних тендерів.",
  alternates: { canonical: "/category" },
};

async function getCounts(): Promise<Record<string, { total: number; active: number }>> {
  const { data } = await supabase.rpc("get_cpv_division_counts");
  const map: Record<string, { total: number; active: number }> = {};
  (data ?? []).forEach((row: any) => {
    map[row.division] = { total: Number(row.total_count), active: Number(row.active_count) };
  });
  return map;
}

export default async function CategoryHubPage() {
  const counts = await getCounts();

  const divisions = CPV_DIVISIONS.map((d) => ({ ...d, total: counts[d.code]?.total ?? 0, active: counts[d.code]?.active ?? 0 }))
    .filter((d) => d.total > 0)
    .sort((a, b) => b.total - a.total);

  return (
    <div className="page-pad" style={{ maxWidth: 1000, margin: "0 auto", padding: "60px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Tender Intel · категорії
      </div>
      <h1 style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(28px, 4vw, 40px)", marginBottom: 16 }}>
        Тендери Prozorro за категоріями
      </h1>
      <p style={{ color: MUTED, fontSize: 15.5, maxWidth: 640, marginBottom: 40, lineHeight: 1.6 }}>
        {divisions.reduce((sum, d) => sum + d.total, 0).toLocaleString("uk-UA")} тендерів у базі, розподілені за{" "}
        {divisions.length} категоріями держзакупівель — від будівельних робіт до медичного обладнання.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 12 }}>
        {divisions.map((d) => (
          <Link
            key={d.code}
            href={`/category/${d.code}`}
            style={{
              display: "block",
              border: `1px solid ${LINE}`,
              borderRadius: 12,
              padding: "18px 20px",
              textDecoration: "none",
              color: "#1C1B1A",
            }}
          >
            <div style={{ fontWeight: 500, fontSize: 14.5, marginBottom: 6 }}>{d.label}</div>
            <div style={{ color: MUTED, fontSize: 13 }}>
              {d.total.toLocaleString("uk-UA")} тендерів{d.active > 0 ? ` · ${d.active.toLocaleString("uk-UA")} активних` : ""}
            </div>
          </Link>
        ))}
      </div>

      <div style={{ marginTop: 40, paddingTop: 24, borderTop: `1px solid ${LINE}`, fontSize: 13.5, color: MUTED }}>
        Шукаєш не тендери, а аукціони з продажу/оренди майна? Дивись{" "}
        <Link href="/sales-category" style={{ color: GREEN }}>категорії Prozorro.Продажі →</Link>
      </div>
    </div>
  );
}
