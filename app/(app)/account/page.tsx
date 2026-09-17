"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

const TIER_LABELS: Record<string, string> = {
  basic: "Basic",
  pro: "Pro",
  enterprise: "Enterprise",
};

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

export default function AccountPage() {
  const [email, setEmail] = useState<string | null>(null);
  const [companyName, setCompanyName] = useState("");
  const [companyNameSaved, setCompanyNameSaved] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const [subscription, setSubscription] = useState<any>(null);
  const [savedTenders, setSavedTenders] = useState<any[]>([]);
  const [drafts, setDrafts] = useState<any[]>([]);
  const [expandedDraft, setExpandedDraft] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Email/назва компанії/тариф — довідкова інформація, не те, заради чого
  // клієнт заходить у кабінет щодня. Ховаємо за розгортанням, щоб перше, що
  // видно на екрані, було корисне: збережені тендери й AI-чернетки.
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [testCheckoutLoading, setTestCheckoutLoading] = useState(false);
  const [testCheckoutError, setTestCheckoutError] = useState<string | null>(null);

  useEffect(() => {
    loadAll();
  }, []);

  async function loadAll() {
    setLoading(true);

    const {
      data: { user },
    } = await supabase.auth.getUser();
    setEmail(user?.email ?? null);

    if (user) {
      const { data: profile } = await supabase
        .from("user_profiles")
        .select("company_name")
        .eq("id", user.id)
        .maybeSingle();
      setCompanyName(profile?.company_name ?? "");
      setCompanyNameSaved(profile?.company_name ?? "");

      const { data: sub } = await supabase
        .from("subscriptions")
        .select("plan, status, current_period_end")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .maybeSingle();
      setSubscription(sub);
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

  async function saveProfile() {
    setSavingProfile(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      await supabase.from("user_profiles").upsert({ id: user.id, company_name: companyName || null });
      setCompanyNameSaved(companyName);
    }
    setSavingProfile(false);
  }

  // Перехід на Pro: бекенд повертає готовий набір полів для форми
  // WayForPay — сабмітимо приховану форму, браузер сам піде на їхню
  // сторінку оплати (стандартний Purchase-флоу, без їхнього JS-віджета).
  async function startCheckout() {
    setCheckoutError(null);
    setCheckoutLoading(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        setCheckoutError("Спочатку увійди в акаунт.");
        return;
      }
      const res = await fetch("/api/checkout/create", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const body = await res.json();
      if (res.status !== 200) {
        setCheckoutError(body.error ?? "Не вдалось почати оплату.");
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
    } catch (err) {
      setCheckoutError("Не вдалось звʼязатись із сервером оплати.");
    } finally {
      setCheckoutLoading(false);
    }
  }

  // ТИМЧАСОВО (2026-09-12): та сама форма/вебхук, що й реальна Pro-підписка,
  // але сума 2 ₴ і без regularMode — щоб перевірити живий платіж наскрізно
  // (3DS → вебхук → payment_events), не витрачаючи 899 ₴ на кожну спробу.
  // Прибрати цю кнопку й startTestCheckout, коли перевірка завершена.
  async function startTestCheckout() {
    setTestCheckoutError(null);
    setTestCheckoutLoading(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        setTestCheckoutError("Спочатку увійди в акаунт.");
        return;
      }
      const res = await fetch("/api/admin/checkout/test", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const body = await res.json();
      if (res.status !== 200) {
        setTestCheckoutError(body.error ?? "Не вдалось почати тестовий платіж.");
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
      setTestCheckoutError("Не вдалось звʼязатись із сервером оплати.");
    } finally {
      setTestCheckoutLoading(false);
    }
  }

  async function removeSaved(tenderId: string) {
    setSavedTenders((prev) => prev.filter((s) => s.tender_id !== tenderId));
    await supabase.from("saved_tenders").delete().eq("tender_id", tenderId);
  }

  if (loading) {
    return (
      <div className="page-pad" style={{ maxWidth: 900, margin: "0 auto", padding: "60px 32px", color: MUTED }}>
        Завантаження...
      </div>
    );
  }

  return (
    <div className="page-pad" style={{ maxWidth: 900, margin: "0 auto", padding: "60px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        TenderIntel · особистий кабінет
      </div>
      <h1 style={{ fontSize: 32, fontWeight: 500, marginBottom: 40 }}>Мій кабінет</h1>

      {/* Збережені тендери */}
      <div style={{ marginBottom: 48 }}>
        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
          ★ Збережені тендери {savedTenders.length > 0 ? `(${savedTenders.length})` : ""}
        </div>
        {savedTenders.length === 0 ? (
          <div style={{ color: MUTED, fontSize: 14 }}>
            Немає збережених тендерів. Натисни ★ біля будь-якого тендеру на{" "}
            <Link href="/dashboard" style={{ color: GREEN }}>дашборді</Link>, щоб зберегти.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column" }}>
            {savedTenders.map((s: any) => {
              const t = s.tenders;
              if (!t) return null;
              return (
                <div
                  key={s.tender_id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 16,
                    padding: "14px 0",
                    borderBottom: `1px solid ${LINE}`,
                  }}
                >
                  <Link href={`/tenders/${t.id}`} style={{ color: "#1C1B1A", textDecoration: "none", flex: 1 }}>
                    <div style={{ fontWeight: 500, fontSize: 15 }}>{t.title}</div>
                    <div style={{ color: MUTED, fontSize: 13 }}>
                      {t.buyers?.name ?? "—"} · {formatMoney(t.estimated_value, t.currency)}
                    </div>
                  </Link>
                  <button
                    onClick={() => removeSaved(t.id)}
                    style={{ background: "none", border: "none", color: MUTED, cursor: "pointer", fontSize: 13 }}
                  >
                    Прибрати
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* AI-чернетки */}
      <div style={{ marginBottom: 48 }}>
        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
          Мої AI-чернетки {drafts.length > 0 ? `(${drafts.length})` : ""}
        </div>
        {drafts.length === 0 ? (
          <div style={{ color: MUTED, fontSize: 14 }}>
            Ще нема згенерованих чернеток. Розгорни будь-який тендер на дашборді й натисни "Згенерувати чернетку".
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {drafts.map((d: any) => (
              <div key={d.id} style={{ border: `1px solid ${LINE}`, borderRadius: 10, overflow: "hidden" }}>
                <div
                  onClick={() => setExpandedDraft(expandedDraft === d.id ? null : d.id)}
                  style={{
                    padding: "14px 18px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    cursor: "pointer",
                    gap: 12,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 500, fontSize: 14 }}>{d.tenders?.title ?? "Тендер видалено"}</div>
                    <div style={{ color: MUTED, fontSize: 12 }}>
                      {new Date(d.generated_at).toLocaleString("uk-UA")}
                    </div>
                  </div>
                  <span style={{ color: MUTED }}>{expandedDraft === d.id ? "▲" : "▼"}</span>
                </div>
                {expandedDraft === d.id && (
                  <div style={{ padding: "0 18px 18px", whiteSpace: "pre-wrap", fontSize: 13.5, lineHeight: 1.6, color: "#1C1B1A" }}>
                    {d.draft_content}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Профіль і тариф — довідкова інформація, згорнута за замовчуванням */}
      <div style={{ borderTop: `1px solid ${LINE}`, paddingTop: 20 }}>
        <button
          onClick={() => setSettingsOpen((v) => !v)}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            background: "none",
            border: "none",
            cursor: "pointer",
            padding: 0,
            fontSize: 13,
            fontWeight: 500,
            color: MUTED,
            fontFamily: "'Inter', sans-serif",
          }}
        >
          Профіль і тариф ({email}) {settingsOpen ? "▲" : "▼"}
        </button>

        {settingsOpen && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 20, marginTop: 20 }}>
            <div style={{ background: GRAY_BG, borderRadius: 12, padding: "24px 28px" }}>
              <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
                Профіль
              </div>
              <div style={{ fontSize: 13, color: MUTED, marginBottom: 4 }}>Email</div>
              <div style={{ fontSize: 15, marginBottom: 16 }}>{email}</div>
              <div style={{ fontSize: 13, color: MUTED, marginBottom: 4 }}>Назва компанії</div>
              <div style={{ fontSize: 12, color: MUTED, marginBottom: 8 }}>
                Підставляється в AI-чернетку заявки замість плейсхолдера — щоб не редагувати документ вручну щоразу.
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Не вказано"
                  style={{
                    flex: 1,
                    padding: "8px 12px",
                    border: `1px solid ${LINE}`,
                    borderRadius: 8,
                    fontFamily: "'Inter', sans-serif",
                    fontSize: 14,
                  }}
                />
                {companyName !== companyNameSaved && (
                  <button
                    onClick={saveProfile}
                    disabled={savingProfile}
                    style={{
                      background: GREEN,
                      color: "white",
                      border: "none",
                      borderRadius: 8,
                      padding: "8px 16px",
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: "pointer",
                    }}
                  >
                    {savingProfile ? "..." : "Зберегти"}
                  </button>
                )}
              </div>
            </div>

            <div style={{ background: GRAY_BG, borderRadius: 12, padding: "24px 28px" }}>
              <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
                Тариф
              </div>
              <div style={{ fontWeight: 500, fontSize: 22, marginBottom: 6 }}>
                {TIER_LABELS[subscription?.plan] ?? "Basic"}
              </div>
              <div style={{ fontSize: 13, color: MUTED, marginBottom: 4 }}>
                {subscription?.status === "active" ? "Активна підписка" : "Безкоштовний тариф"}
              </div>
              {subscription?.current_period_end && (
                <div style={{ fontSize: 13, color: MUTED }}>
                  Діє до {new Date(subscription.current_period_end).toLocaleDateString("uk-UA")}
                </div>
              )}
              {(!subscription || subscription.status !== "active") && (
                <div style={{ marginTop: 12 }}>
                  <button
                    onClick={startCheckout}
                    disabled={checkoutLoading}
                    style={{
                      background: GREEN,
                      color: "white",
                      border: "none",
                      borderRadius: 8,
                      padding: "10px 20px",
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: checkoutLoading ? "default" : "pointer",
                      opacity: checkoutLoading ? 0.6 : 1,
                    }}
                  >
                    {checkoutLoading ? "Зачекай..." : "Перейти на Pro — 899 ₴/міс"}
                  </button>
                  {checkoutError && (
                    <div style={{ color: "#991B1B", fontSize: 13, marginTop: 8 }}>{checkoutError}</div>
                  )}

                  {/* ТИМЧАСОВО, лише для перевірки живого платежу — прибрати після тесту */}
                  <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px dashed #D8B84A" }}>
                    <button
                      onClick={startTestCheckout}
                      disabled={testCheckoutLoading}
                      style={{
                        background: "#FFF7E0",
                        color: "#8A6D00",
                        border: "1px solid #D8B84A",
                        borderRadius: 8,
                        padding: "8px 16px",
                        fontSize: 12.5,
                        fontWeight: 500,
                        cursor: testCheckoutLoading ? "default" : "pointer",
                        opacity: testCheckoutLoading ? 0.6 : 1,
                      }}
                    >
                      ⚠️ {testCheckoutLoading ? "Зачекай..." : "ТЕСТ: платіж на 2 ₴ (тимчасово, для перевірки)"}
                    </button>
                    {testCheckoutError && (
                      <div style={{ color: "#991B1B", fontSize: 13, marginTop: 8 }}>{testCheckoutError}</div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
