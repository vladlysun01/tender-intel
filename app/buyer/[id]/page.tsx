/**
 * app/buyer/[id]/page.tsx
 *
 * Programmatic SEO, лівер 8 (нічна сесія 25.09) — публічна сторінка
 * одного замовника: компанія, що готується подавати заявку, часто гуглить
 * САМЕ замовника перед тим ("тендери [назва замовника]") — запит, який
 * /category не покриває. get_buyer_analytics(uuid) уже відкрита для
 * анонімних запитів (grant ... to anon, живить TenderDetailPanel), тут
 * лише публічна вітрина + сирі дані по замовнику + заклик зареєструватись
 * побачити рекомендовану ставку.
 *
 * БЕЗ generateStaticParams — 17К+ замовників, повний SSG роздув би білд
 * так само, як роздутий сайтмап тендерів (прибраний цієї ж ночі). Повна
 * динаміка (як /tenders/[id], /companies/[id]) + revalidate — сторінка
 * рендериться на перший реальний запит і кешується.
 *
 * ⚠️ buyers має contact_name/contact_email/contact_phone — тут SELECT
 * явно перелічує лише публічні поля (name, region, buyer_type, edrpou),
 * ніколи "*", інакше це витік персональних даних контактних осіб.
 */

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";

export const revalidate = 21600; // 6 год
export const dynamicParams = true;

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

async function getBuyerData(id: string) {
  const [{ data: buyer }, { data: analyticsRows }, { data: sample }] = await Promise.all([
    supabase.from("buyers").select("id, name, region, buyer_type, edrpou").eq("id", id).maybeSingle(),
    supabase.rpc("get_buyer_analytics", { p_buyer_id: id }),
    supabase
      .from("tenders")
      .select("id, title, estimated_value, currency, status, date_published")
      .eq("buyer_id", id)
      .order("date_published", { ascending: false, nullsFirst: false })
      .limit(SAMPLE_SIZE),
  ]);

  return {
    buyer,
    analytics: analyticsRows?.[0] ?? null,
    sample: (sample as any[]) ?? [],
  };
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const { buyer, analytics } = await getBuyerData(id);
  if (!buyer) return {};

  const title = `Тендери: ${buyer.name} — аналітика замовника`;
  const description = analytics?.total_tenders
    ? `${buyer.name}${buyer.region ? ` (${buyer.region})` : ""}: ${Number(analytics.total_tenders).toLocaleString("uk-UA")} тендерів, ${Number(analytics.unique_winners)} різних переможців, типова знижка ${analytics.avg_discount_pct ?? "—"}%. Аналітика замовника й рекомендована ставка на Tender Intel.`
    : `Тендери замовника ${buyer.name}${buyer.region ? ` (${buyer.region})` : ""} на Prozorro — моніторинг і аналітика на Tender Intel.`;

  return {
    title,
    description,
    alternates: { canonical: `/buyer/${id}` },
    openGraph: { title, description },
  };
}

export default async function BuyerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { buyer, analytics, sample } = await getBuyerData(id);
  if (!buyer) notFound();

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "GovernmentOrganization",
    name: buyer.name,
    url: `${SITE_URL}/buyer/${id}`,
    ...(buyer.region ? { areaServed: buyer.region } : {}),
  };

  const openness = analytics && analytics.total_tenders > 1 ? analytics.unique_winners / analytics.total_tenders : null;

  // "Надійність замовника" v1 (2026-09-30) — % власних тендерів
  // замовника, що скінчились "cancelled" (не оплата чи виконання
  // договору — цих даних немає в публічному Prozorro API, перевірено
  // напряму, тому міряємо саме це: як часто замовник оголошує тендер і
  // скасовує його вже після подання заявок). reliability_flag = null,
  // якщо тендерів замовника < 10 — недостатньо даних, не показуємо.
  const RELIABILITY_INFO: Record<string, { emoji: string; label: string; color: string; bg: string }> = {
    reliable: { emoji: "🟢", label: "Надійний", color: "#1F7A4D", bg: "#EFF9F3" },
    elevated: { emoji: "🟡", label: "Підвищений ризик скасувань", color: "#8A6D1F", bg: "#FBF6E8" },
    risky: { emoji: "🔴", label: "Часто скасовує тендери", color: "#B33", bg: "#FBEEEE" },
  };
  const reliability = analytics?.reliability_flag ? RELIABILITY_INFO[analytics.reliability_flag] : null;

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="page-pad" style={{ maxWidth: 1000, margin: "0 auto", padding: "60px 32px" }}>
        <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
          <Link href="/category" style={{ color: GREEN, textDecoration: "none" }}>
            Tender Intel · замовники
          </Link>
        </div>
        <h1 style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(26px, 3.6vw, 38px)", marginBottom: 8, lineHeight: 1.25 }}>
          {buyer.name}
        </h1>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", color: MUTED, fontSize: 14, marginBottom: 32 }}>
          {buyer.region && <span>{buyer.region}</span>}
          {buyer.buyer_type && (
            <>
              <span>·</span>
              <span>{buyer.buyer_type}</span>
            </>
          )}
          {buyer.edrpou && (
            <>
              <span>·</span>
              <span>ЄДРПОУ {buyer.edrpou}</span>
            </>
          )}
        </div>

        {!analytics || !analytics.total_tenders ? (
          <p style={{ color: MUTED, fontSize: 15 }}>Наразі немає даних про тендери цього замовника — синк оновлюється регулярно.</p>
        ) : (
          <>
            <div style={{ display: "flex", gap: 32, flexWrap: "wrap", marginBottom: 32, paddingBottom: 32, borderBottom: `1px solid ${LINE}` }}>
              <div>
                <div style={{ fontWeight: 100, fontSize: 36, fontVariantNumeric: "tabular-nums" }}>{Number(analytics.total_tenders).toLocaleString("uk-UA")}</div>
                <div style={{ color: MUTED, fontSize: 13 }}>тендерів у базі</div>
              </div>
              <div>
                <div style={{ fontWeight: 100, fontSize: 36, fontVariantNumeric: "tabular-nums" }}>{Number(analytics.unique_winners).toLocaleString("uk-UA")}</div>
                <div style={{ color: MUTED, fontSize: 13 }}>різних переможців</div>
              </div>
              <div>
                <div style={{ fontWeight: 100, fontSize: 36, fontVariantNumeric: "tabular-nums" }}>{analytics.avg_bidders ?? "—"}</div>
                <div style={{ color: MUTED, fontSize: 13 }}>учасників у середньому</div>
              </div>
              <div>
                <div style={{ fontWeight: 100, fontSize: 36, fontVariantNumeric: "tabular-nums" }}>{analytics.avg_discount_pct != null ? `${analytics.avg_discount_pct}%` : "—"}</div>
                <div style={{ color: MUTED, fontSize: 13 }}>типова знижка переможця</div>
              </div>
            </div>

            {openness != null && (
              <p style={{ color: MUTED, fontSize: 13.5, marginBottom: reliability ? 12 : 32, marginTop: -16 }}>
                {openness < 0.5
                  ? '⚠️ Схоже на "закритого" замовника — невелика кількість різних переможців відносно кількості тендерів.'
                  : "Замовник регулярно змінює переможців — конкуренція відкрита."}
              </p>
            )}

            {reliability && (
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 8,
                  background: reliability.bg,
                  color: reliability.color,
                  fontSize: 13.5,
                  fontWeight: 500,
                  padding: "8px 16px",
                  borderRadius: 100,
                  marginBottom: 32,
                }}
              >
                <span>{reliability.emoji}</span>
                <span>
                  Надійність замовника: {reliability.label}
                  {analytics.cancel_pct != null && ` — скасовано ${analytics.cancel_pct}% тендерів`}
                </span>
              </div>
            )}

            <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
              Останні тендери
            </div>
            <div style={{ marginBottom: 32 }}>
              {sample.map((t) => (
                <Link
                  key={t.id}
                  href={`/login?mode=signup&redirect=${encodeURIComponent(`/tenders/${t.id}`)}`}
                  style={{ display: "block", padding: "16px 0", borderBottom: `1px solid ${LINE}`, textDecoration: "none", color: "#1C1B1A" }}
                >
                  <div style={{ fontWeight: 500, fontSize: 15, marginBottom: 4 }}>{t.title}</div>
                  <div style={{ color: MUTED, fontSize: 13, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <span>{formatMoney(t.estimated_value, t.currency)}</span>
                    <span
                      style={{ fontSize: 11, padding: "2px 9px", borderRadius: 100, background: GRAY_BG, color: "#1C1B1A", fontWeight: 500 }}
                    >
                      {STATUS_LABELS[t.status ?? ""] ?? t.status ?? "—"}
                    </span>
                  </div>
                </Link>
              ))}
            </div>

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
                <div style={{ fontWeight: 500, fontSize: 16, marginBottom: 4 }}>Рекомендована ставка для перемоги — лише зареєстрованим</div>
                <div style={{ color: MUTED, fontSize: 13.5 }}>
                  Розраховується з типової знижки переможців саме в цього замовника, плюс {Number(analytics.total_tenders).toLocaleString("uk-UA")} тендерів,
                  сповіщення на пошту, AI-чернетка заявки.
                </div>
              </div>
              <Link
                href={`/login?mode=signup&redirect=${encodeURIComponent("/desk")}`}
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
                Зареєструватись безкоштовно →
              </Link>
            </div>
          </>
        )}
      </div>
    </>
  );
}
