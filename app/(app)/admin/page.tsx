"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Script from "next/script";
import { supabase } from "@/lib/supabaseClient";
import LiqPayCheckoutModal from "@/app/LiqPayCheckoutModal";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

function StatTile({ label, value }: { label: string; value: number | string }) {
  return (
    <div style={{ background: GRAY_BG, borderRadius: 12, padding: "20px 22px" }}>
      <div style={{ fontWeight: 100, fontSize: 32 }}>{value}</div>
      <div style={{ color: MUTED, fontSize: 12.5, marginTop: 4 }}>{label}</div>
    </div>
  );
}

export default function AdminPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  // Знайдено 2026-09-21: помилка бекенду (500 — впала одна з RPC у
  // /api/admin/stats) раніше тихо рендерилась як "усе по нулях", бо
  // спецобробка була лише для 401/403 — виглядало як втрата даних, хоча
  // дані на місці, просто запит не долетів. Тепер — явне повідомлення.
  const [loadError, setLoadError] = useState<string | null>(null);
  const [stats, setStats] = useState<any>(null);
  const [recentSignups, setRecentSignups] = useState<any[]>([]);
  const [aiUsage, setAiUsage] = useState<any>(null);
  const [aiUsageByClient, setAiUsageByClient] = useState<any[]>([]);
  const [apiLeads, setApiLeads] = useState<any[]>([]);
  const [testPayLoading, setTestPayLoading] = useState(false);
  const [testPayError, setTestPayError] = useState<string | null>(null);
  // ROADMAP-11: тест LiqPay поруч із WayForPay — окремий стан, той самий
  // патерн (форма → редірект на платіжну сторінку → вебхук). Кнопка
  // просто поверне 503 з lib/liqpay.ts, поки немає реальних ключів.
  const [testPayLiqPayLoading, setTestPayLiqPayLoading] = useState(false);
  const [testPayLiqPayError, setTestPayLiqPayError] = useState<string | null>(null);
  // 2026-09-30: справжня причина переходу на LiqPay — вбудований
  // checkout.js-віджет БЕЗ редіректу на liqpay.ua (на відміну від
  // WayForPay-форми вище). liqpayScriptReady чекає на завантаження
  // static.liqpay.ua/libjs/checkout.js, перш ніж дозволити .init().
  const [liqpayScriptReady, setLiqpayScriptReady] = useState(false);
  // Прев'ю реального checkout-флоу (не 2₴-тест) для Pro/Enterprise окремо
  // — стилізована модалка TenderIntel навколо того самого віджета
  // (запит користувача, 2026-09-30: "окремі вікна для про та інтерпрайс").
  const [planModal, setPlanModal] = useState<"pro" | "enterprise" | null>(null);
  const [planCheckout, setPlanCheckout] = useState<{ data: string; signature: string } | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load() {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      router.replace("/login");
      return;
    }

    const res = await fetch("/api/admin/stats", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });

    if (res.status === 403 || res.status === 401) {
      setDenied(true);
      setLoading(false);
      return;
    }

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      setLoadError(errBody.error ?? `Помилка завантаження (${res.status})`);
      setLoading(false);
      return;
    }

    const body = await res.json();
    setStats(body.stats);
    setRecentSignups(body.recentSignups ?? []);
    setAiUsage(body.aiUsage);
    setAiUsageByClient(body.aiUsageByClient ?? []);
    setApiLeads(body.apiLeads ?? []);
    setLoading(false);
  }

  function formatTokens(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}М`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}тис.`;
    return String(n);
  }

  async function startTestPayment() {
    setTestPayError(null);
    setTestPayLoading(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        setTestPayError("Спочатку увійди в акаунт.");
        return;
      }
      const res = await fetch("/api/admin/checkout/test", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const body = await res.json();
      if (res.status !== 200) {
        setTestPayError(body.error ?? "Не вдалось почати тестовий платіж.");
        return;
      }
      const form = document.createElement("form");
      form.method = "POST";
      form.action = body.action;
      for (const [key, value] of Object.entries(body.fields)) {
        const values = Array.isArray(value) ? value : [value];
        for (const v of values) {
          const input = document.createElement("input");
          input.type = "hidden";
          input.name = key;
          input.value = String(v);
          form.appendChild(input);
        }
      }
      document.body.appendChild(form);
      form.submit();
    } catch {
      setTestPayError("Не вдалось звʼязатись із сервером оплати.");
    } finally {
      setTestPayLoading(false);
    }
  }

  async function startTestPaymentLiqPay() {
    setTestPayLiqPayError(null);
    setTestPayLiqPayLoading(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        setTestPayLiqPayError("Спочатку увійди в акаунт.");
        return;
      }
      const res = await fetch("/api/admin/checkout/test-liqpay", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const body = await res.json();
      if (res.status !== 200) {
        setTestPayLiqPayError(body.error ?? "Не вдалось почати тестовий платіж.");
        return;
      }
      // 2026-09-30: замінено form-post-редірект на вбудований віджет —
      // саме заради цього UX (без переходу на liqpay.ua) і переходимо з
      // WayForPay на LiqPay. Документація: checkout.js, LiqPayCheckout.init.
      const w = window as any;
      if (!w.LiqPayCheckout) {
        setTestPayLiqPayError("Віджет LiqPay ще завантажується, спробуй ще раз за секунду.");
        return;
      }
      const container = document.getElementById("liqpay-embed-widget");
      if (container) container.innerHTML = "";
      w.LiqPayCheckout.init({
        data: body.data,
        signature: body.signature,
        embedTo: "#liqpay-embed-widget",
        mode: "embed",
        language: "uk",
      })
        .on("liqpay.callback", (d: any) => {
          console.log("liqpay.callback", d);
        })
        .on("liqpay.close", () => {
          if (container) container.innerHTML = "";
        });
    } catch {
      setTestPayLiqPayError("Не вдалось звʼязатись із сервером оплати.");
    } finally {
      setTestPayLiqPayLoading(false);
    }
  }

  // Той самий роут, що вже реально обслуговує Pro/Enterprise checkout
  // (app/api/checkout/create-liqpay) — на відміну від test-liqpay вище,
  // рахує справжні 899/3900 ₴ і справжній опис, тому це чесне прев'ю
  // того, що побачить платний клієнт, коли кнопку підключимо на /pricing.
  // Sandbox-ключі — списання не реальне.
  async function openPlanPreview(plan: "pro" | "enterprise") {
    setPlanModal(plan);
    setPlanCheckout(null);
    setPlanError(null);
    setPlanLoading(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        setPlanError("Спочатку увійди в акаунт.");
        return;
      }
      const res = await fetch("/api/checkout/create-liqpay", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ plan }),
      });
      const body = await res.json();
      if (res.status !== 200) {
        setPlanError(body.error ?? "Не вдалось почати оплату.");
        return;
      }
      setPlanCheckout({ data: body.data, signature: body.signature });
    } catch {
      setPlanError("Не вдалось звʼязатись із сервером оплати.");
    } finally {
      setPlanLoading(false);
    }
  }

  function closePlanPreview() {
    setPlanModal(null);
    setPlanCheckout(null);
    setPlanError(null);
  }

  if (loading) {
    return <div className="page-pad" style={{ maxWidth: 1000, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Завантаження...</div>;
  }

  if (denied) {
    return (
      <div className="page-pad" style={{ maxWidth: 1000, margin: "0 auto", padding: "60px 32px", color: MUTED }}>
        Ця сторінка лише для адміністратора.
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="page-pad" style={{ maxWidth: 1000, margin: "0 auto", padding: "60px 32px" }}>
        <div style={{ color: "#991B1B", fontSize: 15, marginBottom: 8 }}>Не вдалось завантажити статистику: {loadError}</div>
        <div style={{ color: MUTED, fontSize: 13 }}>Дані в базі нікуди не зникли — це помилка запиту. Онови сторінку або спробуй пізніше.</div>
      </div>
    );
  }

  return (
    <div className="page-pad" style={{ maxWidth: 1000, margin: "0 auto", padding: "60px 32px" }}>
      <Script
        src="https://static.liqpay.ua/libjs/checkout.js"
        strategy="afterInteractive"
        onLoad={() => setLiqpayScriptReady(true)}
      />
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        TenderIntel · адмінка
      </div>
      <h1 style={{ fontSize: 32, fontWeight: 500, marginBottom: 40 }}>Стан продукту</h1>

      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Клієнти
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 14, marginBottom: 40 }}>
        <StatTile label="зареєстровано акаунтів" value={stats?.total_users ?? 0} />
        <StatTile label="активних email-підписок" value={stats?.active_email_subscriptions ?? 0} />
        <StatTile label="стежень за компаніями" value={stats?.company_watches_count ?? 0} />
        <StatTile label="збережених тендерів" value={stats?.saved_tenders_count ?? 0} />
      </div>

      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Використання продукту
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 14, marginBottom: 40 }}>
        <StatTile label="AI-чернеток згенеровано" value={stats?.ai_drafts_count ?? 0} />
        <StatTile label="повідомлень у чаті з AI" value={stats?.chat_messages_count ?? 0} />
        <StatTile label="листів надіслано всього" value={stats?.emails_sent_total ?? 0} />
      </div>

      {/* Раніше не було жодної видимості в реальні витрати на AI —
          ai_feature_usage логувався лише для rate-limit, ніхто не бачив
          суму (запит користувача 2026-09-19: "щоб не було такого що
          заплатив за Pro, а витратив токенів на Enterprise"). З
          2026-09-20 free-тариф на Gemini (дешевше), Pro/Enterprise на
          Claude (lib/ai-router.ts) — тому розбивка по провайдеру, а не
          одна сума. Орієнтовна вартість, не факт з рахунку. */}
      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        AI-використання (Claude / Gemini)
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 14, marginBottom: 12 }}>
        <StatTile label="AI-дій за 24г" value={aiUsage?.actions_today ?? 0} />
        <StatTile
          label="Claude токени за 24г (вх./вих.)"
          value={`${formatTokens(aiUsage?.claude_input_tokens_today ?? 0)} / ${formatTokens(aiUsage?.claude_output_tokens_today ?? 0)}`}
        />
        <StatTile
          label="Gemini токени за 24г (вх./вих.)"
          value={`${formatTokens(aiUsage?.gemini_input_tokens_today ?? 0)} / ${formatTokens(aiUsage?.gemini_output_tokens_today ?? 0)}`}
        />
        <StatTile label="орієнтовно $ за 24г" value={`$${(aiUsage?.estimated_cost_today_usd ?? 0).toFixed(3)}`} />
        <StatTile label="орієнтовно $ всього" value={`$${(aiUsage?.estimated_cost_total_usd ?? 0).toFixed(2)}`} />
      </div>
      <div style={{ color: MUTED, fontSize: 12.5, marginBottom: 24 }}>
        Claude Haiku 4.5: $1/$5, Gemini Flash: $0.30/$2.50 за 1М вх./вих. токенів — орієнтир, не факт з рахунку.
      </div>
      {aiUsageByClient.length > 0 && (
        <div style={{ marginBottom: 40, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${LINE}`, textAlign: "left", color: MUTED }}>
                <th style={{ padding: "8px 10px", fontWeight: 500 }}>Клієнт</th>
                <th style={{ padding: "8px 10px", fontWeight: 500 }}>AI-дій</th>
                <th style={{ padding: "8px 10px", fontWeight: 500 }}>Claude (вх./вих.)</th>
                <th style={{ padding: "8px 10px", fontWeight: 500 }}>Gemini (вх./вих.)</th>
                <th style={{ padding: "8px 10px", fontWeight: 500 }}>≈$</th>
                <th style={{ padding: "8px 10px", fontWeight: 500 }}>Востаннє</th>
              </tr>
            </thead>
            <tbody>
              {aiUsageByClient.map((c: any, i: number) => (
                <tr key={i} style={{ borderBottom: `1px solid ${LINE}` }}>
                  <td style={{ padding: "8px 10px" }}>{c.email ?? c.identifier}</td>
                  <td style={{ padding: "8px 10px" }}>{c.actions_count}</td>
                  <td style={{ padding: "8px 10px" }}>
                    {formatTokens(c.claude_input_tokens)} / {formatTokens(c.claude_output_tokens)}
                  </td>
                  <td style={{ padding: "8px 10px" }}>
                    {formatTokens(c.gemini_input_tokens)} / {formatTokens(c.gemini_output_tokens)}
                  </td>
                  <td style={{ padding: "8px 10px" }}>${c.estimated_cost_usd.toFixed(3)}</td>
                  <td style={{ padding: "8px 10px", color: MUTED }}>{new Date(c.last_used_at).toLocaleString("uk-UA")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Холодний аутріч (outreach_contacts)
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 14, marginBottom: 40 }}>
        <StatTile label="компаній у базі контактів" value={stats?.outreach_total ?? 0} />
        <StatTile label="знайдено email" value={stats?.outreach_with_email ?? 0} />
        <StatTile label="відповіли" value={stats?.outreach_replied ?? 0} />
      </div>

      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Дані в базі
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 14, marginBottom: 40 }}>
        <StatTile label="тендерів" value={(stats?.total_tenders ?? 0).toLocaleString?.("uk-UA") ?? stats?.total_tenders} />
        <StatTile label="компаній" value={stats?.total_companies ?? 0} />
        <StatTile label="замовників" value={stats?.total_buyers ?? 0} />
        <StatTile label="планів закупівель" value={stats?.total_plans ?? 0} />
      </div>

      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Дії
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", marginBottom: 40 }}>
        <Link
          href="/admin/funnel"
          style={{ padding: "10px 18px", borderRadius: 8, background: GREEN, color: "#fff", fontSize: 14, fontWeight: 500 }}
        >
          Лійка активації →
        </Link>
        {/* ROADMAP-16 — трафік лендінгу/pricing/новин, до цього не було
            жодної видимості за межами застосунку взагалі. */}
        <Link
          href="/admin/traffic"
          style={{ padding: "10px 18px", borderRadius: 8, background: GREEN, color: "#fff", fontSize: 14, fontWeight: 500 }}
        >
          Трафік сайту →
        </Link>
        {/* Забув додати цей лінк при першому білді "статейника" — сторінка
            /admin/articles існувала, але потрапити на неї можна було лише
            напряму по URL чи з листа (знайдено користувачем 2026-09-21). */}
        <Link
          href="/admin/articles"
          style={{ padding: "10px 18px", borderRadius: 8, background: GREEN, color: "#fff", fontSize: 14, fontWeight: 500 }}
        >
          Статейник (чернетки на апрув) →
        </Link>
        <button
          onClick={startTestPayment}
          disabled={testPayLoading}
          style={{
            padding: "10px 18px",
            borderRadius: 8,
            background: GRAY_BG,
            border: `1px solid ${LINE}`,
            fontSize: 14,
            cursor: testPayLoading ? "default" : "pointer",
            opacity: testPayLoading ? 0.6 : 1,
          }}
        >
          {testPayLoading ? "Готую платіж…" : "Тестовий платіж WayForPay (2 ₴)"}
        </button>
        {testPayError && <span style={{ color: "#B33", fontSize: 13 }}>{testPayError}</span>}
        {/* ROADMAP-11: та сама перевірка для LiqPay, щойно з'являться
            реальні ключі — до того просто поверне 503. */}
        <button
          onClick={startTestPaymentLiqPay}
          disabled={testPayLiqPayLoading}
          style={{
            padding: "10px 18px",
            borderRadius: 8,
            background: GRAY_BG,
            border: `1px solid ${LINE}`,
            fontSize: 14,
            cursor: testPayLiqPayLoading ? "default" : "pointer",
            opacity: testPayLiqPayLoading ? 0.6 : 1,
          }}
        >
          {testPayLiqPayLoading ? "Готую платіж…" : "Тестовий платіж LiqPay (2 ₴)"}
        </button>
        {testPayLiqPayError && <span style={{ color: "#B33", fontSize: 13 }}>{testPayLiqPayError}</span>}
      </div>
      <div style={{ color: MUTED, fontSize: 12.5, marginTop: -28, marginBottom: 16 }}>
        WayForPay-кнопка — form-редірект на secure.wayforpay.com (як і зараз на живому /pricing). LiqPay-кнопка
        монтує checkout.js-віджет прямо тут, нижче, без переходу на інший домен — це і є UX, заради якого переходимо.
        Обидві перевіряють той самий ланцюжок (оплата → вебхук → payment_events) на суму 2 ₴, без regularMode.
      </div>
      {/* Контейнер для вбудованого LiqPay-віджета (checkout.js, mode:
          "embed") — порожній, доки не натиснута кнопка "Тестовий платіж
          LiqPay". min-height, щоб не стрибав layout після монтування. */}
      <div id="liqpay-embed-widget" style={{ maxWidth: 460, marginBottom: 24 }} />

      <div style={{ display: "flex", gap: 12, marginBottom: 8 }}>
        <button
          onClick={() => openPlanPreview("pro")}
          style={{ padding: "10px 18px", borderRadius: 8, background: "#0A0A0A", color: "#fff", border: "none", fontSize: 14, cursor: "pointer" }}
        >
          Прев'ю оплати: Pro (899 ₴)
        </button>
        <button
          onClick={() => openPlanPreview("enterprise")}
          style={{ padding: "10px 18px", borderRadius: 8, background: "#123726", color: "#fff", border: "none", fontSize: 14, cursor: "pointer" }}
        >
          Прев'ю оплати: Enterprise (3 900 ₴)
        </button>
      </div>
      <div style={{ color: MUTED, fontSize: 12.5, marginBottom: 40 }}>
        Реальний роут /api/checkout/create-liqpay (той самий, що зрештою підключимо на /pricing) — справжня сума й
        опис тарифу, у стилізованій під TenderIntel модалці. Sandbox-ключі — списання несправжнє.
      </div>

      <LiqPayCheckoutModal
        open={planModal !== null}
        title={planModal === "enterprise" ? "Оплата Enterprise" : "Оплата Pro"}
        subtitle={planModal === "enterprise" ? "Команда без обмежень, повний API, персональний онбординг" : "Необмежені AI-чернетки, AI-чат і ризик-сигнали"}
        priceLabel={planModal === "enterprise" ? "3 900 ₴ / місяць" : "899 ₴ / місяць"}
        checkout={planCheckout}
        loading={planLoading}
        error={planError}
        scriptReady={liqpayScriptReady}
        onClose={closePlanPreview}
      />

      {/* Заявки з форми на /pricing (EnterpriseLeadForm) раніше тихо
          лягали в api_leads без жодного сповіщення чи місця, де їх
          побачити (знайдено користувачем 2026-09-19). Тепер тут + лист
          на пошту адміну одразу при відправці (app/api/api-leads). */}
      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Заявки Enterprise / API ({apiLeads.length})
      </div>
      {apiLeads.length === 0 ? (
        <div style={{ color: MUTED, fontSize: 14, marginBottom: 40 }}>Ще нема жодної заявки.</div>
      ) : (
        <div style={{ marginBottom: 40, display: "flex", flexDirection: "column", gap: 10 }}>
          {apiLeads.map((l: any) => (
            <div
              key={l.id}
              style={{
                background: GRAY_BG,
                borderRadius: 12,
                padding: "14px 18px",
                fontSize: 13.5,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 4 }}>
                <span style={{ fontWeight: 600 }}>
                  {l.company_name} <span style={{ fontWeight: 400, color: MUTED }}>({l.lead_type === "enterprise" ? "Enterprise" : "API"})</span>
                </span>
                <span style={{ color: MUTED }}>{new Date(l.created_at).toLocaleString("uk-UA")}</span>
              </div>
              <div style={{ color: MUTED }}>
                {l.contact_name} · <a href={`mailto:${l.email}`} style={{ color: GREEN }}>{l.email}</a>
                {l.expected_volume && ` · очікуваний обсяг: ${l.expected_volume}`}
              </div>
              {l.comment && <div style={{ color: MUTED, marginTop: 4 }}>{l.comment}</div>}
            </div>
          ))}
        </div>
      )}

      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Останні реєстрації
      </div>
      {recentSignups.length === 0 ? (
        <div style={{ color: MUTED, fontSize: 14 }}>Ще нема жодної реєстрації.</div>
      ) : (
        <div>
          {recentSignups.map((s: any, i: number) => (
            <div
              key={i}
              style={{
                display: "flex",
                justifyContent: "space-between",
                padding: "10px 0",
                borderBottom: `1px solid ${LINE}`,
                fontSize: 13.5,
              }}
            >
              <span>{s.email}</span>
              <span style={{ color: MUTED }}>{new Date(s.created_at).toLocaleString("uk-UA")}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
