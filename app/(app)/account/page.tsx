"use client";

/**
 * app/(app)/account/page.tsx
 *
 * ЛК — особисті налаштування (2026-09-25, запит користувача: "справа
 * вгорі є кнопка профілю і там є лк, добав в той лк запросити колегу
 * та профіль і тариф — в тому лк будуть персональні настройки й
 * інформація"). Робочі інструменти (конвеєр, критерії, дайджест,
 * сповіщення, чернетки) переїхали на /desk — ця сторінка тепер лише
 * профіль, тариф, команда й реферали, спільні для обох вкладок
 * Тендери/Продажі, тому доступ сюди — через випадне меню акаунту в
 * шапці, не через контекстну вкладку сайдбару.
 */

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import ReferralSection from "./ReferralSection";
import TeamSection from "./TeamSection";
import CalendarSection from "./CalendarSection";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

const TIER_LABELS: Record<string, string> = {
  basic: "Basic",
  pro: "Pro",
  enterprise: "Enterprise",
  pro_test: "Pro (тестовий платіж)", // /api/admin/checkout/test — щоб не плутати з реальною Pro
};

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

const cardStyle: React.CSSProperties = {
  border: `1px solid ${LINE}`,
  borderRadius: 14,
  padding: "24px 26px",
  transition: "background .5s ease",
  boxShadow: "0 22px 44px -22px rgba(15,20,18,0.16), 0 6px 14px -8px rgba(15,20,18,0.07)",
};

export default function AccountPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState<string | null>(null);
  const [companyName, setCompanyName] = useState("");
  const [companyNameSaved, setCompanyNameSaved] = useState("");
  // ROADMAP-23 (2026-10-04) — без цього персональні рекомендації тендерів
  // (get_recommended_tenders) не мають звідки взяти "мою" історію перемог/
  // замовників: user_profiles раніше не мав ЖОДНОГО зв'язку з конкретним
  // рядком companies, лише вільний текст company_name.
  const [companyEdrpou, setCompanyEdrpou] = useState("");
  const [companyEdrpouSaved, setCompanyEdrpouSaved] = useState("");
  // 2026-10-04 — повернути блок "Рекомендовано для вас" на /desk після
  // того, як користувач закрив його там хрестиком.
  const [hideRecommended, setHideRecommended] = useState(false);
  const [recommendedToggleSaving, setRecommendedToggleSaving] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  const [subscription, setSubscription] = useState<any>(null);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [paymentHistory, setPaymentHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [checkoutLoading, setCheckoutLoading] = useState<"pro" | "enterprise" | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelConfirming, setCancelConfirming] = useState(false);

  const [paymentChecking, setPaymentChecking] = useState(false);
  const pollAttemptsRef = useRef(0);

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (searchParams.get("payment") !== "pending") return;
    setPaymentChecking(true);
    pollAttemptsRef.current = 0;
    const interval = setInterval(async () => {
      pollAttemptsRef.current += 1;
      await loadAll();
      if (pollAttemptsRef.current >= 10) {
        clearInterval(interval);
        setPaymentChecking(false);
      }
    }, 3000);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (subscription?.status === "active" && paymentChecking) setPaymentChecking(false);
  }, [subscription, paymentChecking]);

  async function loadAll() {
    setLoading((prev) => prev);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    setEmail(user?.email ?? null);

    if (user) {
      const { data: profile } = await supabase
        .from("user_profiles")
        .select("company_name, company_edrpou, hide_recommended_tenders")
        .eq("id", user.id)
        .maybeSingle();
      setHideRecommended(!!profile?.hide_recommended_tenders);
      setCompanyName(profile?.company_name ?? "");
      setCompanyNameSaved(profile?.company_name ?? "");
      setCompanyEdrpou(profile?.company_edrpou ?? "");
      setCompanyEdrpouSaved(profile?.company_edrpou ?? "");

      const { data: sub } = await supabase
        .from("subscriptions")
        .select("id, plan, status, current_period_end, wayforpay_order_ref")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      setSubscription(sub);

      const { data: key } = await supabase
        .from("api_keys")
        .select("key")
        .eq("user_id", user.id)
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      setApiKey(key?.key ?? null);

      const { data: payments } = await supabase
        .from("payment_events")
        .select("amount, currency, transaction_status, order_reference, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(24);
      setPaymentHistory(payments ?? []);
    }

    setLoading(false);
  }

  async function saveProfile() {
    setSavingProfile(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      await supabase.from("user_profiles").upsert({ id: user.id, company_name: companyName || null, company_edrpou: companyEdrpou.trim() || null });
      setCompanyNameSaved(companyName);
      setCompanyEdrpouSaved(companyEdrpou);
    }
    setSavingProfile(false);
  }

  async function toggleRecommended() {
    setRecommendedToggleSaving(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const next = !hideRecommended;
      await supabase.from("user_profiles").upsert({ id: user.id, hide_recommended_tenders: next });
      setHideRecommended(next);
    }
    setRecommendedToggleSaving(false);
  }

  // 2026-10-01 (явний запит користувача: "вей фор пей... так не працює,
  // будем використовувати лише лік пей") — замість form-POST на
  // WayForPay ведемо на /checkout/[plan] (вбудований LiqPay-віджет, уже
  // перевірений реальним платежем).
  function startCheckout(plan: "pro" | "enterprise") {
    router.push(`/checkout/${plan}`);
  }

  async function cancelSubscription() {
    setCancelError(null);
    setCancelLoading(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        setCancelError("Спочатку увійди в акаунт.");
        return;
      }
      const res = await fetch("/api/subscription/cancel", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      const body = await res.json();
      if (res.status !== 200) {
        setCancelError(body.error ?? "Не вдалось скасувати підписку.");
        return;
      }
      setCancelConfirming(false);
      await loadAll();
    } catch {
      setCancelError("Не вдалось звʼязатись із сервером.");
    } finally {
      setCancelLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="page-pad" style={{ maxWidth: 900, margin: "0 auto", padding: "60px 32px", color: MUTED }}>
        Завантаження...
      </div>
    );
  }

  const isActive = subscription?.status === "active";
  const isCancelledGrace =
    subscription?.status === "cancelled" && subscription?.current_period_end && new Date(subscription.current_period_end) > new Date();
  // 7-денний безкоштовний Pro-трайл при реєстрації (2026-10-01) — окремий
  // статус від реальної оплати, щоб нижче НЕ показувати кнопку "Скасувати
  // підписку" (нема чого скасовувати через платіжного провайдера).
  const isTrialing =
    subscription?.status === "trialing" && subscription?.current_period_end && new Date(subscription.current_period_end) > new Date();
  const hasPaidAccess = isActive || isCancelledGrace || isTrialing;

  return (
    <div className="page-pad" style={{ maxWidth: 1000, margin: "0 auto", padding: "60px 24px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        TenderIntel · особистий кабінет
      </div>
      <h1 style={{ fontSize: 32, fontWeight: 500, marginBottom: 24 }}>Профіль і налаштування</h1>

      {paymentChecking && (
        <div style={{ background: "#FFF7E0", border: "1px solid #D8B84A", borderRadius: 10, padding: "14px 18px", marginBottom: 24, fontSize: 14, color: "#6B5300" }}>
          ⏳ Перевіряємо оплату… Це займає кілька секунд — сторінка оновиться сама, щойно банк підтвердить платіж.
        </div>
      )}
      {!paymentChecking && searchParams.get("payment") === "pending" && !isActive && (
        <div style={{ background: "#FEF2F2", border: "1px solid #FCA5A5", borderRadius: 10, padding: "14px 18px", marginBottom: 24, fontSize: 14, color: "#991B1B" }}>
          Оплату ще не підтверджено. Якщо гроші списались, а тариф тут не оновився за кілька хвилин — напиши нам, ми перевіримо вручну.
        </div>
      )}
      {!paymentChecking && searchParams.get("payment") === "pending" && isActive && (
        <div style={{ background: "#EFF9F3", border: `1px solid ${GREEN}`, borderRadius: 10, padding: "14px 18px", marginBottom: 24, fontSize: 14, color: GREEN }}>
          ✓ Оплату підтверджено, тариф {TIER_LABELS[subscription?.plan] ?? ""} активний.
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 20, marginBottom: 20 }}>
        <div style={{ background: GRAY_BG, borderRadius: 12, padding: "24px 28px" }}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>Профіль</div>
          <div style={{ fontSize: 13, color: MUTED, marginBottom: 4 }}>Email</div>
          <div style={{ fontSize: 15, marginBottom: 16 }}>{email}</div>
          <div style={{ fontSize: 13, color: MUTED, marginBottom: 4 }}>Назва компанії</div>
          <div style={{ fontSize: 12, color: MUTED, marginBottom: 8 }}>
            Підставляється в AI-чернетку заявки замість плейсхолдера — щоб не редагувати документ вручну щоразу.
          </div>
          <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
            <input
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="Не вказано"
              style={{ flex: 1, padding: "8px 12px", border: `1px solid ${LINE}`, borderRadius: 8, fontFamily: "'Inter', sans-serif", fontSize: 14 }}
            />
          </div>

          {/* ROADMAP-23 (2026-10-04) — без ЄДРПОУ "Рекомендовано для вас"
              на /desk не має звідки взяти персональну історію компанії. */}
          <div style={{ fontSize: 13, color: MUTED, marginBottom: 4 }}>ЄДРПОУ компанії</div>
          <div style={{ fontSize: 12, color: MUTED, marginBottom: 8 }}>
            Щоб бачити персональні рекомендації тендерів на основі власної історії перемог.
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              value={companyEdrpou}
              onChange={(e) => setCompanyEdrpou(e.target.value.replace(/\D/g, ""))}
              placeholder="напр. 12345678"
              inputMode="numeric"
              style={{ flex: 1, padding: "8px 12px", border: `1px solid ${LINE}`, borderRadius: 8, fontFamily: "'Inter', sans-serif", fontSize: 14 }}
            />
            {(companyName !== companyNameSaved || companyEdrpou !== companyEdrpouSaved) && (
              <button
                onClick={saveProfile}
                disabled={savingProfile}
                style={{ background: GREEN, color: "white", border: "none", borderRadius: 8, padding: "8px 16px", fontSize: 13, fontWeight: 500, cursor: "pointer" }}
              >
                {savingProfile ? "..." : "Зберегти"}
              </button>
            )}
          </div>

          {/* 2026-10-04 — повернути блок, якщо користувач закрив його ✕
              на /desk. Видно лише коли ЄДРПОУ взагалі заданий — без
              нього блок і так ніколи не показується. */}
          {companyEdrpouSaved && (
            <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 14, fontSize: 13, color: MUTED, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={!hideRecommended}
                onChange={toggleRecommended}
                disabled={recommendedToggleSaving}
                style={{ accentColor: GREEN, width: 15, height: 15, cursor: "pointer" }}
              />
              Показувати "Рекомендовано для вас" на деску
            </label>
          )}
        </div>

        <div style={{ background: GRAY_BG, borderRadius: 12, padding: "24px 28px" }}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>Тариф</div>
          <div style={{ fontWeight: 500, fontSize: 22, marginBottom: 6 }}>{TIER_LABELS[subscription?.plan] ?? "Basic"}</div>
          <div style={{ fontSize: 13, color: MUTED, marginBottom: 4 }}>
            {isActive ? "Активна підписка" : isCancelledGrace ? "Скасовано — не поновиться" : isTrialing ? "Пробний період" : "Безкоштовний тариф"}
          </div>
          {hasPaidAccess && subscription?.current_period_end && (
            <div style={{ fontSize: 13, color: MUTED }}>
              {isCancelledGrace ? "Доступ діє до " : isTrialing ? "Трайл діє до " : "Наступне списання "}
              {new Date(subscription.current_period_end).toLocaleDateString("uk-UA")}
            </div>
          )}

          {hasPaidAccess && subscription?.plan === "enterprise" && (
            <div style={{ marginTop: 16, paddingTop: 16, borderTop: `1px solid ${LINE}` }}>
              <div style={{ fontSize: 12, color: MUTED, marginBottom: 6 }}>API-ключ</div>
              {apiKey ? (
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <code style={{ flex: 1, background: "white", border: `1px solid ${LINE}`, borderRadius: 8, padding: "8px 10px", fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {apiKey}
                  </code>
                  <button onClick={() => navigator.clipboard.writeText(apiKey)} style={{ background: "white", border: `1px solid ${LINE}`, borderRadius: 8, padding: "8px 12px", fontSize: 12, cursor: "pointer" }}>
                    Копіювати
                  </button>
                </div>
              ) : (
                <div style={{ fontSize: 12.5, color: MUTED }}>Ключ видається автоматично протягом хвилини після оплати — онови сторінку.</div>
              )}
            </div>
          )}

          {isTrialing && (
            <div style={{ marginTop: 16, paddingTop: 16, borderTop: `1px solid ${LINE}` }}>
              <button
                onClick={() => startCheckout("pro")}
                disabled={checkoutLoading !== null}
                style={{ background: GREEN, color: "white", border: "none", borderRadius: 8, padding: "10px 20px", fontSize: 13, fontWeight: 500, cursor: checkoutLoading ? "default" : "pointer", opacity: checkoutLoading ? 0.6 : 1 }}
              >
                {checkoutLoading === "pro" ? "Зачекай..." : "Оформити Pro зараз, не чекати кінця трайлу"}
              </button>
              {checkoutError && <div style={{ color: "#991B1B", fontSize: 13, marginTop: 8 }}>{checkoutError}</div>}
            </div>
          )}

          {hasPaidAccess ? (
            isActive && (
              <div style={{ marginTop: 16, paddingTop: 16, borderTop: `1px solid ${LINE}` }}>
                {!cancelConfirming ? (
                  <button onClick={() => setCancelConfirming(true)} style={{ background: "none", border: "none", color: "#991B1B", fontSize: 13, cursor: "pointer", padding: 0 }}>
                    Скасувати підписку
                  </button>
                ) : (
                  <div>
                    <div style={{ fontSize: 13, marginBottom: 10 }}>Доступ лишиться до кінця оплаченого періоду, далі картку більше не спишуть. Точно скасувати?</div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        onClick={cancelSubscription}
                        disabled={cancelLoading}
                        style={{ background: "#991B1B", color: "white", border: "none", borderRadius: 8, padding: "8px 16px", fontSize: 13, fontWeight: 500, cursor: "pointer" }}
                      >
                        {cancelLoading ? "..." : "Так, скасувати"}
                      </button>
                      <button
                        onClick={() => setCancelConfirming(false)}
                        style={{ background: "white", border: `1px solid ${LINE}`, borderRadius: 8, padding: "8px 16px", fontSize: 13, cursor: "pointer" }}
                      >
                        Передумав
                      </button>
                    </div>
                    {cancelError && <div style={{ color: "#991B1B", fontSize: 13, marginTop: 8 }}>{cancelError}</div>}
                  </div>
                )}
              </div>
            )
          ) : (
            <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-start" }}>
              <button
                onClick={() => startCheckout("pro")}
                disabled={checkoutLoading !== null}
                style={{ background: GREEN, color: "white", border: "none", borderRadius: 8, padding: "10px 20px", fontSize: 13, fontWeight: 500, cursor: checkoutLoading ? "default" : "pointer", opacity: checkoutLoading ? 0.6 : 1 }}
              >
                {checkoutLoading === "pro" ? "Зачекай..." : "Перейти на Pro — 899 ₴/міс"}
              </button>
              <button
                onClick={() => startCheckout("enterprise")}
                disabled={checkoutLoading !== null}
                style={{ background: "#0F2A1D", color: "white", border: "none", borderRadius: 8, padding: "10px 20px", fontSize: 13, fontWeight: 500, cursor: checkoutLoading ? "default" : "pointer", opacity: checkoutLoading ? 0.6 : 1 }}
              >
                {checkoutLoading === "enterprise" ? "Зачекай..." : "Оформити Enterprise — 3 900 ₴/міс"}
              </button>
              {checkoutError && <div style={{ color: "#991B1B", fontSize: 13 }}>{checkoutError}</div>}
            </div>
          )}
        </div>
      </div>

      {paymentHistory.length > 0 && (
        <div style={{ ...cardStyle, marginBottom: 20 }}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>Історія платежів</div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            {paymentHistory.map((p, i) => (
              <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: `1px solid ${LINE}`, fontSize: 13.5 }}>
                <span style={{ color: MUTED }}>{new Date(p.created_at).toLocaleString("uk-UA")}</span>
                <span style={{ fontWeight: 500 }}>{formatMoney(p.amount, p.currency)}</span>
                <span
                  style={{
                    fontSize: 12,
                    padding: "3px 10px",
                    borderRadius: 100,
                    background: p.transaction_status === "Approved" ? "#EFF9F3" : GRAY_BG,
                    color: p.transaction_status === "Approved" ? GREEN : MUTED,
                  }}
                >
                  {p.transaction_status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ ...cardStyle, marginBottom: 20 }}>
        <TeamSection />
      </div>

      <div style={{ ...cardStyle, marginBottom: 20 }}>
        <ReferralSection />
      </div>

      <div style={cardStyle}>
        <CalendarSection />
      </div>
    </div>
  );
}
