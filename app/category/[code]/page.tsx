/**
 * app/category/[code]/page.tsx
 *
 * Programmatic SEO, крок 2 (2026-09-25) — сторінка однієї категорії:
 * реальна статистика + список останніх тендерів + заклик зареєструватись
 * побачити все. generateStaticParams рендерить усі реальні дивізії під
 * час білду (SEO-переваги SSG), revalidate — ISR-оновлення без нового
 * білду при кожній зміні даних.
 *
 * Правка того ж дня: посилання на кожен тендер ведуть НЕ прямо на
 * /tenders/[id] (той живе під (app) і завжди вимагає сесію — гість
 * мовчки відбивав на /login без контексту), а на /login?redirect=...
 * з поверненням саме на клікнутий тендер після входу.
 */

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";
import { CPV_DIVISIONS } from "@/lib/cpvDivisions";

export const revalidate = 21600; // 6 год

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  realtime: { transport: ws as any },
});

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";
const SITE_URL = process.env.SITE_URL ?? "https://tender-intel.com";
const SAMPLE_SIZE = 15;

const STATUS_LABELS: Record<string, string> = {
  active: "Активний",
  "active.enquiries": "Прийом запитань",
  "active.tendering": "Прийом заявок",
  "active.auction": "Аукціон",
  "active.qualification": "Кваліфікація",
  "active.awarded": "Визначено переможця",
  complete: "Завершено",
  cancelled: "Скасовано",
  unsuccessful: "Не відбувся",
};

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

function divisionByCode(code: string) {
  return CPV_DIVISIONS.find((d) => d.code === code);
}

async function getCategoryData(code: string) {
  const [{ count: totalCount }, { count: activeCount }, { data: sample }, { data: topValue }] = await Promise.all([
    supabase.from("tenders").select("*", { count: "exact", head: true }).like("cpv_code", `${code}%`),
    supabase
      .from("tenders")
      .select("*", { count: "exact", head: true })
      .like("cpv_code", `${code}%`)
      .not("status", "in", "(complete,cancelled,unsuccessful)"),
    supabase
      .from("tenders")
      .select("id, title, estimated_value, currency, status, date_published, buyers(id, name, region)")
      .like("cpv_code", `${code}%`)
      .order("date_published", { ascending: false, nullsFirst: false })
      .limit(SAMPLE_SIZE),
    supabase
      .from("tenders")
      .select("estimated_value")
      .like("cpv_code", `${code}%`)
      .not("estimated_value", "is", null)
      .order("estimated_value", { ascending: false })
      .limit(1),
  ]);

  return {
    totalCount: totalCount ?? 0,
    activeCount: activeCount ?? 0,
    sample: (sample as any[]) ?? [],
    maxValue: topValue?.[0]?.estimated_value ?? null,
  };
}

export async function generateStaticParams() {
  return CPV_DIVISIONS.map((d) => ({ code: d.code }));
}

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }): Promise<Metadata> {
  const { code } = await params;
  const division = divisionByCode(code);
  if (!division) return {};

  const { totalCount, activeCount } = await getCategoryData(code);
  const title = `Тендери: ${division.label} — Prozorro`;
  const description = `${totalCount.toLocaleString("uk-UA")} тендерів у категорії «${division.label}» на Prozorro${
    activeCount > 0 ? `, ${activeCount.toLocaleString("uk-UA")} активних зараз` : ""
  } — моніторинг, аналітика замовників і AI-чернетка заявки на Tender Intel.`;

  return {
    title,
    description,
    alternates: { canonical: `/category/${code}` },
    openGraph: { title, description },
  };
}

export default async function CategoryPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const division = divisionByCode(code);
  if (!division) notFound();

  const { totalCount, activeCount, sample, maxValue } = await getCategoryData(code);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `Тендери: ${division.label}`,
    url: `${SITE_URL}/category/${code}`,
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="page-pad" style={{ maxWidth: 1000, margin: "0 auto", padding: "60px 32px" }}>
        <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
          <Link href="/category" style={{ color: GREEN, textDecoration: "none" }}>
            Tender Intel · категорії
          </Link>
        </div>
        <h1 style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(28px, 4vw, 40px)", marginBottom: 20 }}>
          Тендери: {division.label}
        </h1>

        {totalCount === 0 ? (
          <p style={{ color: MUTED, fontSize: 15 }}>Наразі немає даних по цій категорії — синк оновлюється регулярно.</p>
        ) : (
          <>
            <div style={{ display: "flex", gap: 32, flexWrap: "wrap", marginBottom: 40, paddingBottom: 32, borderBottom: `1px solid ${LINE}` }}>
              <div>
                <div style={{ fontWeight: 100, fontSize: 36, fontVariantNumeric: "tabular-nums" }}>{totalCount.toLocaleString("uk-UA")}</div>
                <div style={{ color: MUTED, fontSize: 13 }}>тендерів у базі</div>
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
                  <div style={{ color: MUTED, fontSize: 13 }}>найбільший тендер</div>
                </div>
              )}
            </div>

            <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
              Останні тендери
            </div>
            <div style={{ marginBottom: 32 }}>
              {sample.map((t) => (
                // /tenders/[id] живе під (app) і завжди вимагає сесію —
                // пряме посилання туди анонімного відвідувача (і, ймовірно,
                // Google-краулер) мовчки відбивало на /login без жодного
                // контексту (знайдено 2026-09-25, живим curl-тестом).
                // Ведемо одразу на реєстрацію З return-адресою на цей-таки
                // тендер — після входу людина потрапляє саме туди, куди
                // клікала, а не губить намір на порожньому /login.
                // Рядок сам НЕ обгорнутий у <Link> — заголовок і назва
                // замовника ведуть у двох різних, чесних напрямках (тендер
                // vs. досьє замовника), вкладені <a> в <a> невалідні в HTML.
                <div key={t.id} style={{ padding: "16px 0", borderBottom: `1px solid ${LINE}` }}>
                  <Link
                    href={`/login?mode=signup&redirect=${encodeURIComponent(`/tenders/${t.id}`)}`}
                    style={{ display: "block", fontWeight: 500, fontSize: 15, marginBottom: 4, textDecoration: "none", color: "#1C1B1A" }}
                  >
                    {t.title}
                  </Link>
                  <div style={{ color: MUTED, fontSize: 13, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    {/* Публічне досьє замовника (лівер 8, 2026-09-25) —
                        реальний пошуковий запит "тендери [замовник]", яка
                        /category сама не покриває. */}
                    {t.buyers?.id ? (
                      <Link href={`/buyer/${t.buyers.id}`} style={{ color: GREEN, textDecoration: "none" }}>
                        {t.buyers.name}
                      </Link>
                    ) : (
                      <span>—</span>
                    )}
                    <span>·</span>
                    <span>{formatMoney(t.estimated_value, t.currency)}</span>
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
                      {STATUS_LABELS[t.status ?? ""] ?? t.status ?? "—"}
                    </span>
                  </div>
                </div>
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
                    Ще {(totalCount - SAMPLE_SIZE).toLocaleString("uk-UA")} тендерів у категорії «{division.label}»
                  </div>
                  <div style={{ color: MUTED, fontSize: 13.5 }}>
                    Зареєструйся безкоштовно — фільтри за регіоном і сумою, сповіщення на пошту, аналітика замовників.
                  </div>
                </div>
                <Link
                  href={`/login?mode=signup&redirect=${encodeURIComponent("/dashboard")}`}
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
