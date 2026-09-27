/**
 * app/sales-category/[method]/page.tsx
 *
 * Programmatic SEO, двійник /category/[code] для Prozorro.Продажі (лівер
 * 7, нічна сесія 25.09). generateStaticParams рендерить усі 13 реальних
 * категорій під час білду, revalidate — ISR-оновлення без нового білду.
 *
 * Посилання на кожен лот ведуть НЕ прямо на /sales/[id] (той живе під
 * (app) і завжди вимагає сесію), а на /login?redirect=... з поверненням
 * саме на клікнутий лот після входу — той самий урок, що вже виправив
 * аналогічний мертвий лінк на /category/[code] цієї ж ночі.
 */

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";
import { SALE_CATEGORIES, saleCategoryByCode } from "@/lib/saleCategories";

export const revalidate = 21600; // 6 год

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  realtime: { transport: ws as any },
});

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";
const SITE_URL = process.env.SITE_URL ?? "https://www.tender-intel.com";
const SAMPLE_SIZE = 15;

const STATUS_LABELS: Record<string, string> = {
  active: "Активний",
  "active.tendering": "Приймаються заявки",
  "active.auction": "Аукціон",
  complete: "Завершено",
  cancelled: "Скасовано",
  unsuccessful: "Не відбувся",
};

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

async function getCategoryData(code: string) {
  const [{ data: statsRows }, { data: sample }] = await Promise.all([
    supabase.rpc("get_distinct_selling_methods"),
    supabase.rpc("get_sale_category_sample", { p_category: code, p_limit: SAMPLE_SIZE }),
  ]);

  const stats = (statsRows ?? []).find((r: any) => r.selling_method === code);

  return {
    totalCount: stats ? Number(stats.lot_count) : 0,
    activeCount: stats ? Number(stats.active_count) : 0,
    maxValue: stats?.max_value ?? null,
    sample: (sample as any[]) ?? [],
  };
}

export async function generateStaticParams() {
  return SALE_CATEGORIES.map((c) => ({ method: c.code }));
}

export async function generateMetadata({ params }: { params: Promise<{ method: string }> }): Promise<Metadata> {
  const { method } = await params;
  const category = saleCategoryByCode(method);
  if (!category) return {};

  const { totalCount, activeCount } = await getCategoryData(method);
  const title = `${category.label} — аукціони Prozorro.Продажі`;
  const description = `${totalCount.toLocaleString("uk-UA")} лотів у категорії «${category.label}» на Prozorro.Продажі${
    activeCount > 0 ? `, ${activeCount.toLocaleString("uk-UA")} активних зараз` : ""
  } — моніторинг, аналіз документів AI, розрахунок ROI на Tender Intel.`;

  return {
    title,
    description,
    alternates: { canonical: `/sales-category/${method}` },
    openGraph: { title, description },
  };
}

export default async function SalesCategoryPage({ params }: { params: Promise<{ method: string }> }) {
  const { method } = await params;
  const category = saleCategoryByCode(method);
  if (!category) notFound();

  const { totalCount, activeCount, maxValue, sample } = await getCategoryData(method);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `Prozorro.Продажі: ${category.label}`,
    url: `${SITE_URL}/sales-category/${method}`,
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="page-pad" style={{ maxWidth: 1000, margin: "0 auto", padding: "60px 32px" }}>
        <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
          <Link href="/sales-category" style={{ color: GREEN, textDecoration: "none" }}>
            Tender Intel · Prozorro.Продажі · категорії
          </Link>
        </div>
        <h1 style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(28px, 4vw, 40px)", marginBottom: 20 }}>
          Prozorro.Продажі: {category.label}
        </h1>

        {totalCount === 0 ? (
          <p style={{ color: MUTED, fontSize: 15 }}>Наразі немає даних по цій категорії — синк оновлюється регулярно.</p>
        ) : (
          <>
            <div style={{ display: "flex", gap: 32, flexWrap: "wrap", marginBottom: 40, paddingBottom: 32, borderBottom: `1px solid ${LINE}` }}>
              <div>
                <div style={{ fontWeight: 100, fontSize: 36, fontVariantNumeric: "tabular-nums" }}>{totalCount.toLocaleString("uk-UA")}</div>
                <div style={{ color: MUTED, fontSize: 13 }}>лотів у базі</div>
              </div>
              {activeCount > 0 && (
                <div>
                  <div style={{ fontWeight: 100, fontSize: 36, fontVariantNumeric: "tabular-nums", color: GREEN }}>
                    {activeCount.toLocaleString("uk-UA")}
                  </div>
                  <div style={{ color: MUTED, fontSize: 13 }}>активних зараз</div>
                </div>
              )}
              {maxValue && (
                <div>
                  <div style={{ fontWeight: 100, fontSize: 36, fontVariantNumeric: "tabular-nums" }}>{formatMoney(maxValue, "UAH")}</div>
                  <div style={{ color: MUTED, fontSize: 13 }}>найбільший лот</div>
                </div>
              )}
            </div>

            <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
              Останні лоти
            </div>
            <div style={{ marginBottom: 32 }}>
              {sample.map((l) => (
                <Link
                  key={l.id}
                  href={`/login?mode=signup&redirect=${encodeURIComponent(`/sales/${l.id}`)}`}
                  style={{ display: "block", padding: "16px 0", borderBottom: `1px solid ${LINE}`, textDecoration: "none", color: "#1C1B1A" }}
                >
                  <div style={{ fontWeight: 500, fontSize: 15, marginBottom: 4 }}>{l.title}</div>
                  <div style={{ color: MUTED, fontSize: 13, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <span>{l.seller_name ?? "—"}</span>
                    <span>·</span>
                    <span>{l.region ?? "—"}</span>
                    <span>·</span>
                    <span>{formatMoney(l.value_amount, l.currency)}</span>
                    <span
                      style={{
                        fontSize: 11,
                        padding: "2px 9px",
                        borderRadius: 100,
                        background: GRAY_BG,
                        color: "#1C1B1A",
                        fontWeight: 500,
                      }}
                    >
                      {STATUS_LABELS[l.status ?? ""] ?? l.status ?? "—"}
                    </span>
                  </div>
                </Link>
              ))}
            </div>

            {totalCount > SAMPLE_SIZE && (
              <div
                style={{
                  background: GRAY_BG,
                  borderRadius: 16,
                  padding: "32px 28px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 20,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <div style={{ fontWeight: 500, fontSize: 16, marginBottom: 4 }}>
                    Ще {(totalCount - SAMPLE_SIZE).toLocaleString("uk-UA")} лотів у категорії «{category.label}»
                  </div>
                  <div style={{ color: MUTED, fontSize: 13.5 }}>
                    Зареєструйся безкоштовно — фільтри за регіоном і сумою, сповіщення на пошту, AI-аналіз документів.
                  </div>
                </div>
                <Link
                  href={`/login?mode=signup&redirect=${encodeURIComponent("/sales")}`}
                  style={{
                    background: GREEN,
                    color: "white",
                    padding: "12px 24px",
                    borderRadius: 100,
                    fontSize: 14,
                    fontWeight: 600,
                    textDecoration: "none",
                    whiteSpace: "nowrap",
                  }}
                >
                  Переглянути всі →
                </Link>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
