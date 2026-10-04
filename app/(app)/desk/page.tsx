"use client";

/**
 * app/(app)/desk/page.tsx
 *
 * "Деск" (робоча зона) — переїхало з /account (2026-09-25, запит
 * користувача: "цей лк де конвеєр давай переіменуємо в деск... коли
 * перемикаєся між тендерами та продажами шоб відкривався деск а не
 * дашборд"). /account лишається — але тепер це ЛК особистих налаштувань
 * (профіль/тариф/команда), а робочі інструменти (конвеєр, збережене,
 * чернетки, критерії, сповіщення, дайджест) живуть тут — головна ціль
 * навігації при перемиканні вкладок Тендери/Продажі.
 *
 * Порядок блоків — прямий запит користувача: конвеєр (на всю ширину) →
 * одним рядком [Збережені тендери, Мої чернетки, Критерії пошуку] →
 * наступний рядок [Мої сповіщення, Тижневий дайджест].
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import DigestSection from "../account/DigestSection";
import SearchCriteriaSection from "../account/SearchCriteriaSection";
import PipelineSection from "../account/PipelineSection";
import DraftFillIn from "@/app/DraftFillIn";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

// Той самий токен тіні, що фічі-картки на лендінгу (app/page.tsx) — щоб
// світлі блоки деску читались як окремі картки, а не як текст на фоні
// (запит користувача, 2026-09-26: "добав тіні до всіх світлих блоків").
const cardStyle: React.CSSProperties = {
  border: `1px solid ${LINE}`,
  borderRadius: 14,
  padding: "24px 26px",
  boxShadow: "0 22px 44px -22px rgba(15,20,18,0.16), 0 6px 14px -8px rgba(15,20,18,0.07)",
};

export default function DeskPage() {
  const [userId, setUserId] = useState<string | null>(null);
  const [savedTenders, setSavedTenders] = useState<any[]>([]);
  const [drafts, setDrafts] = useState<any[]>([]);
  const [expandedDraft, setExpandedDraft] = useState<string | null>(null);
  const [draftFilled, setDraftFilled] = useState<Record<string, string>>({});
  const [alerts, setAlerts] = useState<{ tenderAlerts: any[]; saleLotAlerts: any[]; saleCompanyWatches: any[]; companyWatches: any[] } | null>(null);
  const [alertsLoading, setAlertsLoading] = useState(true);
  const [removingAlert, setRemovingAlert] = useState<string | null>(null);
  // ROADMAP-18 (2026-09-30) — Enterprise-вебхук на алерт: id рядка, який
  // зараз редагується (щоб не тримати окремий інпут-стан на кожен з них).
  const [webhookEditing, setWebhookEditing] = useState<string | null>(null);
  const [webhookDraft, setWebhookDraft] = useState("");
  const [webhookSaving, setWebhookSaving] = useState(false);
  const [webhookError, setWebhookError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // ROADMAP-23 (2026-10-04) — AI TenderAdvisor: персоналізовані
  // рекомендації. recommendedEdrpou === null — ще не перевірили;
  // "" (порожній рядок) — перевірили, ЄДРПОУ не задано.
  const [recommended, setRecommended] = useState<any[]>([]);
  const [recommendedEdrpou, setRecommendedEdrpou] = useState<string | null>(null);
  const [recommendedLoading, setRecommendedLoading] = useState(true);
  // 2026-10-04 (запит користувача: "зроби його клікабельним шоб
  // користувач міг нажати крестик і воно більше не висвічувалось, було в
  // профілю") — закривається ✕ на блоці, стан пам'ятається в базі,
  // повернути можна з /account.
  const [recommendedHidden, setRecommendedHidden] = useState(false);

  useEffect(() => {
    loadAll();
    loadAlerts();
  }, []);

  async function loadAll() {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    setUserId(user?.id ?? null);

    if (user) {
      const { data: profile } = await supabase
        .from("user_profiles")
        .select("company_edrpou, hide_recommended_tenders")
        .eq("id", user.id)
        .maybeSingle();
      const edrpou = profile?.company_edrpou ?? "";
      setRecommendedEdrpou(edrpou);
      setRecommendedHidden(!!profile?.hide_recommended_tenders);
      if (edrpou) {
        const { data: rec } = await supabase.rpc("get_recommended_tenders", { p_edrpou: edrpou, p_limit: 8 });
        setRecommended(rec ?? []);
      }
      setRecommendedLoading(false);
    } else {
      setRecommendedLoading(false);
    }

    const { data: saved } = await supabase
      .from("saved_tenders")
      .select("tender_id, created_at, tenders(id, title, estimated_value, currency, status, buyers(name, region))")
      .order("created_at", { ascending: false });
    setSavedTenders(saved ?? []);

    const { data: draftsData } = await supabase
      .from("ai_bid_drafts")
      .select("id, draft_content, generated_at, tenders(id, title)")
      .order("generated_at", { ascending: false })
      .limit(50);
    setDrafts(draftsData ?? []);

    setLoading(false);
  }

  async function loadAlerts() {
    setAlertsLoading(true);
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      setAlertsLoading(false);
      return;
    }
    try {
      const res = await fetch("/api/account/alerts", { headers: { Authorization: `Bearer ${session.access_token}` } });
      if (res.ok) setAlerts(await res.json());
    } finally {
      setAlertsLoading(false);
    }
  }

  async function dismissRecommended() {
    if (!userId) return;
    setRecommendedHidden(true); // оптимістично, не чекаючи відповіді бази
    await supabase.from("user_profiles").upsert({ id: userId, hide_recommended_tenders: true });
  }

  async function removeAlert(table: string, id: string) {
    setRemovingAlert(id);
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      setRemovingAlert(null);
      return;
    }
    await fetch("/api/account/alerts", {
      method: "DELETE",
      headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ table, id }),
    });
    await loadAlerts();
    setRemovingAlert(null);
  }

  async function saveWebhook(id: string) {
    setWebhookSaving(true);
    setWebhookError(null);
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      setWebhookSaving(false);
      return;
    }
    const res = await fetch("/api/account/alerts", {
      method: "PATCH",
      headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ id, webhook_url: webhookDraft.trim() }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      setWebhookError(body.error ?? "Не вдалось зберегти.");
      setWebhookSaving(false);
      return;
    }
    setWebhookEditing(null);
    setWebhookSaving(false);
    await loadAlerts();
  }

  async function removeSaved(tenderId: string) {
    setSavedTenders((prev) => prev.filter((s) => s.tender_id !== tenderId));
    await supabase.from("saved_tenders").delete().eq("tender_id", tenderId);
  }

  const allAlerts = alerts
    ? [
        ...alerts.tenderAlerts.map((a: any) => ({ id: a.id, table: "email_subscriptions", icon: "📄", text: `Тендери: ${a.category ?? "усі категорії"} · ${a.region ?? "усі регіони"}`, freq: a.frequency, webhookUrl: a.webhook_url ?? null })),
        ...alerts.saleLotAlerts.map((a: any) => ({ id: a.id, table: "sale_lot_subscriptions", icon: "🏛", text: `Продажі: ${a.selling_method ?? "усі типи"} · ${a.region ?? "усі регіони"}`, freq: a.frequency })),
        ...alerts.saleCompanyWatches.map((a: any) => ({ id: a.id, table: "sale_watches", icon: "🔔", text: `Продавець/учасник: ${a.entity_name ?? a.edrpou}`, freq: a.frequency })),
        ...alerts.companyWatches.map((a: any) => ({ id: a.id, table: "company_watches", icon: "🏢", text: `Компанія: ${a.companies?.name ?? a.company_id}`, freq: a.frequency })),
      ]
    : [];

  if (loading) {
    return (
      <div className="page-pad" style={{ maxWidth: 900, margin: "0 auto", padding: "60px 32px", color: MUTED }}>
        Завантаження...
      </div>
    );
  }

  return (
    <div className="page-pad" style={{ maxWidth: 1400, margin: "0 auto", padding: "60px 24px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        TenderIntel · деск
      </div>
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 32, fontWeight: 500 }}>Мій деск</h1>
      </div>

      <div style={{ ...cardStyle, marginBottom: 20 }}>
        <PipelineSection />
      </div>

      {/* Збережені тендери / Мої чернетки / Критерії пошуку — одним рядком */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20, marginBottom: 20 }}>
        <div style={cardStyle}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
            ★ Збережені тендери {savedTenders.length > 0 ? `(${savedTenders.length})` : ""}
          </div>
          {savedTenders.length === 0 ? (
            <div style={{ color: MUTED, fontSize: 13.5 }}>
              Немає збережених тендерів. Натисни ★ на{" "}
              <Link href="/dashboard" style={{ color: GREEN }}>списку тендерів</Link>, щоб зберегти.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", maxHeight: 420, overflowY: "auto" }}>
              {savedTenders.map((s: any) => {
                const t = s.tenders;
                if (!t) return null;
                return (
                  <div key={s.tender_id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "12px 0", borderBottom: `1px solid ${LINE}` }}>
                    <Link href={`/tenders/${t.id}`} style={{ color: "#1C1B1A", textDecoration: "none", flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 500, fontSize: 13.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.title}</div>
                      <div style={{ color: MUTED, fontSize: 12 }}>
                        {t.buyers?.name ?? "—"} · {formatMoney(t.estimated_value, t.currency)}
                      </div>
                    </Link>
                    <button onClick={() => removeSaved(t.id)} style={{ background: "none", border: "none", color: MUTED, cursor: "pointer", fontSize: 12, flexShrink: 0 }}>
                      Прибрати
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div style={cardStyle}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
            Мої AI-чернетки {drafts.length > 0 ? `(${drafts.length})` : ""}
          </div>
          {drafts.length === 0 ? (
            <div style={{ color: MUTED, fontSize: 13.5 }}>
              Ще нема згенерованих чернеток. Розгорни тендер у конвеєрі й натисни "Згенерувати чернетку".
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 420, overflowY: "auto" }}>
              {drafts.map((d: any) => (
                <div key={d.id} style={{ border: `1px solid ${LINE}`, borderRadius: 10, overflow: "hidden" }}>
                  <div
                    onClick={() => setExpandedDraft(expandedDraft === d.id ? null : d.id)}
                    style={{ padding: "12px 14px", display: "flex", justifyContent: "space-between", alignItems: "center", cursor: "pointer", gap: 10 }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 500, fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{d.tenders?.title ?? "Тендер видалено"}</div>
                      <div style={{ color: MUTED, fontSize: 11.5 }}>{new Date(d.generated_at).toLocaleString("uk-UA")}</div>
                    </div>
                    <span style={{ color: MUTED, flexShrink: 0 }}>{expandedDraft === d.id ? "▲" : "▼"}</span>
                  </div>
                  {expandedDraft === d.id && (
                    <div style={{ padding: "0 14px 14px" }}>
                      <div style={{ fontSize: 13, lineHeight: 1.6, color: "#1C1B1A" }}>
                        <DraftFillIn text={d.draft_content} onChange={(finalText) => setDraftFilled((prev) => ({ ...prev, [d.id]: finalText }))} />
                      </div>
                      <div style={{ display: "flex", gap: 10, marginTop: 12, alignItems: "center", flexWrap: "wrap" }}>
                        <button
                          onClick={() => navigator.clipboard.writeText(draftFilled[d.id] ?? d.draft_content)}
                          style={{ background: "white", border: `1px solid ${LINE}`, padding: "7px 14px", borderRadius: 8, fontSize: 12.5, cursor: "pointer" }}
                        >
                          Скопіювати
                        </button>
                        <span style={{ color: MUTED, fontSize: 11.5 }}>Заповни підсвічені поля, тоді копіюй</span>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={cardStyle}>
          {userId && <SearchCriteriaSection currentUserId={userId} />}
        </div>
      </div>

      {/* Мої сповіщення / Тижневий дайджест — наступний рядок */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20 }}>
        <div style={cardStyle}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 8 }}>
            🔔 Мої сповіщення {allAlerts.length > 0 ? `(${allAlerts.length})` : ""}
          </div>
          {/* Раніше бот ніде на сайті не згадувався (2026-09-26, запит користувача) —
              хоча інтерактивний бот сповіщень за критеріями вже роками працює
              (app/api/telegram-webhook). Найлогічніше місце — саме тут, поруч із
              налаштуванням сповіщень, як альтернатива email-дайджесту. */}
          <a
            href="https://t.me/tender_intel_newsBot"
            target="_blank"
            rel="noreferrer"
            style={{ display: "inline-block", fontSize: 12.5, color: MUTED, textDecoration: "none", marginBottom: 16 }}
          >
            ✈️ Сповіщення також можна отримувати в <span style={{ color: GREEN, fontWeight: 600 }}>Telegram-боті →</span>
          </a>
          {alertsLoading ? (
            <div style={{ color: MUTED, fontSize: 13.5 }}>Завантаження...</div>
          ) : allAlerts.length === 0 ? (
            <div style={{ color: MUTED, fontSize: 13.5 }}>
              Нема активних сповіщень. Налаштуй фільтр-алерт на{" "}
              <Link href="/dashboard" style={{ color: GREEN }}>тендерах</Link> чи{" "}
              <Link href="/sales" style={{ color: GREEN }}>Продажах</Link>.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", maxHeight: 420, overflowY: "auto" }}>
              {allAlerts.map((a: any) => (
                <div key={`${a.table}-${a.id}`} style={{ padding: "11px 0", borderBottom: `1px solid ${LINE}` }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
                    <div style={{ fontSize: 13.5 }}>
                      <span style={{ marginRight: 8 }}>{a.icon}</span>
                      {a.text}
                      <span style={{ color: MUTED, fontSize: 11.5 }}> · {a.freq === "weekly" ? "раз на тиждень" : "миттєво"}</span>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 14, flexShrink: 0 }}>
                      {/* Webhook — лише для тендер-алертів (email_subscriptions),
                          ROADMAP-18, Enterprise-only (перевіряється на сервері
                          при збереженні, не тут). */}
                      {a.table === "email_subscriptions" && (
                        <button
                          onClick={() => {
                            setWebhookEditing(webhookEditing === a.id ? null : a.id);
                            setWebhookDraft(a.webhookUrl ?? "");
                            setWebhookError(null);
                          }}
                          style={{ background: "none", border: "none", color: a.webhookUrl ? GREEN : MUTED, cursor: "pointer", fontSize: 12 }}
                        >
                          🔗 {a.webhookUrl ? "Webhook увімкнено" : "Webhook"}
                        </button>
                      )}
                      <button onClick={() => removeAlert(a.table, a.id)} disabled={removingAlert === a.id} style={{ background: "none", border: "none", color: MUTED, cursor: "pointer", fontSize: 12, flexShrink: 0 }}>
                        {removingAlert === a.id ? "..." : "Прибрати"}
                      </button>
                    </div>
                  </div>
                  {webhookEditing === a.id && (
                    <div style={{ marginTop: 10, display: "flex", gap: 8, alignItems: "flex-start" }}>
                      <div style={{ flex: 1 }}>
                        <input
                          value={webhookDraft}
                          onChange={(e) => setWebhookDraft(e.target.value)}
                          placeholder="https://hooks.slack.com/... або URL твого CRM (лише Enterprise)"
                          style={{ width: "100%", boxSizing: "border-box", padding: "8px 10px", border: `1px solid ${LINE}`, borderRadius: 8, fontSize: 12.5, fontFamily: "'Inter', sans-serif" }}
                        />
                        {webhookError && <div style={{ color: "#C0392B", fontSize: 11.5, marginTop: 6 }}>{webhookError}</div>}
                      </div>
                      <button
                        onClick={() => saveWebhook(a.id)}
                        disabled={webhookSaving}
                        style={{ background: GREEN, color: "white", border: "none", borderRadius: 8, padding: "8px 14px", fontSize: 12.5, fontWeight: 500, cursor: webhookSaving ? "default" : "pointer" }}
                      >
                        {webhookSaving ? "..." : "Зберегти"}
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={cardStyle}>
          {userId && <DigestSection currentUserId={userId} />}
        </div>
      </div>

      {/* ROADMAP-23 — AI TenderAdvisor, персоналізовані рекомендації.
          2026-10-04 (запит користувача): перенесено вниз деску (було
          одразу після конвеєра — забагато уваги на початку), БЕЗ ЄДРПОУ
          блок взагалі не рендериться (раніше показував підказку "додай
          ЄДРПОУ" — заважало тим, хто цим не планує користуватись), і тепер
          закривається ✕ — стан пам'ятається в базі, повернути можна з
          /account ("Показувати рекомендації на деску"). */}
      {!recommendedLoading && recommendedEdrpou && !recommendedHidden && (
        <div style={{ ...cardStyle, marginTop: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500 }}>
              🎯 Рекомендовано для вас
            </div>
            <button
              onClick={dismissRecommended}
              title="Сховати (можна повернути в налаштуваннях акаунту)"
              style={{ background: "none", border: "none", color: MUTED, cursor: "pointer", fontSize: 16, lineHeight: 1, padding: 2 }}
            >
              ✕
            </button>
          </div>
          {recommended.length === 0 ? (
            <div style={{ color: MUTED, fontSize: 13.5 }}>
              Поки немає активних тендерів, що відповідають твоєму профілю — перевір пізніше.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {recommended.map((t: any) => (
                <Link
                  key={t.tender_id}
                  href={`/tenders/${t.tender_id}`}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 16,
                    padding: "12px 14px",
                    borderRadius: 10,
                    border: `1px solid ${LINE}`,
                    textDecoration: "none",
                    color: "#1C1B1A",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 500, fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {t.title}
                    </div>
                    <div style={{ color: MUTED, fontSize: 12.5, marginTop: 2 }}>
                      {t.buyer_name} · {formatMoney(t.estimated_value, t.currency)} · до{" "}
                      {new Date(t.deadline).toLocaleDateString("uk-UA")}
                    </div>
                    <div style={{ color: GREEN, fontSize: 11.5, marginTop: 2 }}>{t.reason}</div>
                  </div>
                  <div
                    style={{
                      flexShrink: 0,
                      width: 44,
                      height: 44,
                      borderRadius: "50%",
                      border: `2px solid ${GREEN}`,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 14,
                      fontWeight: 600,
                      color: GREEN,
                    }}
                  >
                    {t.fit_score}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
