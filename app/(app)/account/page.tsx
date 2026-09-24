"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import DigestSection from "./DigestSection";
import SearchCriteriaSection from "./SearchCriteriaSection";
import DraftFillIn from "@/app/DraftFillIn";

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

// Спільний "конверт" для блоків ЛК 2.0 — однакова рамка/радіус/відступ
// на всіх картках, щоб сторінка читалась як щільний набір плиток
// (референс користувача 2026-09-24), а не як розрізнені секції.
const cardStyle: React.CSSProperties = {
  border: `1px solid ${LINE}`,
  borderRadius: 14,
  padding: "24px 26px",
  transition: "background .5s ease",
};

function highlightStyle(active: boolean): React.CSSProperties {
  return active ? { background: "#EFF9F3", borderColor: GREEN } : {};
}

// Плитка-показник зверху — клікабельна, скролить і підсвічує свій блок:
// саме та "взаємодія блоків із користувачем" з запиту, а не просто цифри.
function StatTile({
  label,
  value,
  sub,
  onClick,
}: {
  label: string;
  value: ReactNode;
  sub?: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      style={{
        textAlign: "left",
        background: "white",
        border: `1px solid ${LINE}`,
        borderRadius: 12,
        padding: "16px 18px",
        cursor: "pointer",
        fontFamily: "'Inter', sans-serif",
        display: "flex",
        flexDirection: "column",
        gap: 4,
      }}
    >
      <div style={{ fontSize: 11, letterSpacing: 1, textTransform: "uppercase", color: MUTED, fontWeight: 600 }}>
        {label}
      </div>
      <div style={{ fontSize: 26, fontWeight: 100, lineHeight: 1.1 }}>{value}</div>
      {sub && <div style={{ fontSize: 11.5, color: MUTED }}>{sub}</div>}
    </button>
  );
}

export default function AccountPage() {
  const searchParams = useSearchParams();
  const [email, setEmail] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [companyName, setCompanyName] = useState("");
  const [companyNameSaved, setCompanyNameSaved] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const [subscription, setSubscription] = useState<any>(null);
  const [apiKey, setApiKey] = useState<string | null>(null);
  const [savedTenders, setSavedTenders] = useState<any[]>([]);
  const [savedLots, setSavedLots] = useState<any[]>([]);
  const [paymentHistory, setPaymentHistory] = useState<any[]>([]);
  const [drafts, setDrafts] = useState<any[]>([]);
  const [expandedDraft, setExpandedDraft] = useState<string | null>(null);
  // Фінальний текст з підставленими в поля значеннями (DraftFillIn) —
  // саме його копіюємо, а не сирий шаблон з плейсхолдерами "[...]".
  const [draftFilled, setDraftFilled] = useState<Record<string, string>>({});
  const [aiUsageToday, setAiUsageToday] = useState<number | null>(null);
  const [alerts, setAlerts] = useState<{
    tenderAlerts: any[];
    saleLotAlerts: any[];
    saleCompanyWatches: any[];
    companyWatches: any[];
  } | null>(null);
  const [alertsLoading, setAlertsLoading] = useState(true);
  const [removingAlert, setRemovingAlert] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Блоки ЛК 2.0 (запит користувача 2026-09-24, референс — щільний
  // дашборд-стиль на кшталт адмінок Vizora): усе видно одразу без
  // розгортань, а плитки зверху клікабельні й скролять/підсвічують
  // відповідний блок нижче — блоки "реагують" на дію користувача.
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [criteriaCount, setCriteriaCount] = useState(0);
  function jumpTo(id: string) {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    setHighlightId(id);
    setTimeout(() => setHighlightId((cur) => (cur === id ? null : cur)), 1600);
  }
  const [checkoutLoading, setCheckoutLoading] = useState<"pro" | "enterprise" | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [cancelConfirming, setCancelConfirming] = useState(false);

  // Повернення з WayForPay (returnUrl = /account?payment=pending) — сам
  // редірект браузера НЕ несе надійного статусу платежу (джерело правди —
  // вебхук, який може прийти за кілька секунд ПІСЛЯ редіректу), тож
  // опитуємо власну підписку кілька разів замість того, щоб довіряти
  // query-параметрам WayForPay.
  const [paymentChecking, setPaymentChecking] = useState(false);
  const pollAttemptsRef = useRef(0);

  useEffect(() => {
    loadAll();
    loadAlerts();
  }, []);

  // email_subscriptions/sale_lot_subscriptions/sale_watches навмисно без
  // RLS-читання для клієнта (лише публічний INSERT) — /api/account/alerts
  // читає їх сервером, звіряючи з РЕАЛЬНИМ email/user_id із сесії.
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
      const res = await fetch("/api/account/alerts", {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (res.ok) setAlerts(await res.json());
    } finally {
      setAlertsLoading(false);
    }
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

  // Зупиняємо опитування одразу, щойно бачимо активну підписку — не чекати
  // повних 10 спроб, якщо вебхук прилетів швидко.
  useEffect(() => {
    if (subscription?.status === "active" && paymentChecking) setPaymentChecking(false);
  }, [subscription, paymentChecking]);

  async function loadAll() {
    setLoading((prev) => prev); // не блимаємо "Завантаження" при повторних опитуваннях
    const {
      data: { user },
    } = await supabase.auth.getUser();
    setEmail(user?.email ?? null);
    setUserId(user?.id ?? null);

    if (user) {
      const { data: profile } = await supabase
        .from("user_profiles")
        .select("company_name")
        .eq("id", user.id)
        .maybeSingle();
      setCompanyName(profile?.company_name ?? "");
      setCompanyNameSaved(profile?.company_name ?? "");

      // Найсвіжіший рядок — checkout/create вставляє новий запис на КОЖНУ
      // спробу оплати (включно з невдалими), тож без limit(1) .maybeSingle()
      // впав би з помилкою, щойно з'явився б другий рядок в історії.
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

      // Той самий 24-годинний ковзний ліміт, що й lib/aiUsageLimit.ts
      // (не календарний день) — щоб цифра тут точно збігалась з тим,
      // коли реально відновиться ліміт.
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { count: usageCount } = await supabase
        .from("ai_feature_usage")
        .select("id", { count: "exact", head: true })
        .eq("identifier", user.id)
        .gte("used_at", since);
      setAiUsageToday(usageCount ?? 0);

      const { data: lots } = await supabase
        .from("saved_lots")
        .select("id, lot_id, status, created_at, sale_lots(id, title, value_amount, currency, status, selling_method)")
        .order("created_at", { ascending: false });
      setSavedLots(lots ?? []);

      // Для бухгалтерії/звітності ФОП — хоча б список списань з датою й
      // сумою, поки нема повноцінних PDF-рахунків (окрема більша задача).
      const { data: payments } = await supabase
        .from("payment_events")
        .select("amount, currency, transaction_status, order_reference, created_at")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(24);
      setPaymentHistory(payments ?? []);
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

  // Перехід на Pro/Enterprise: бекенд повертає готовий набір полів для
  // форми WayForPay — сабмітимо приховану форму, браузер сам піде на їхню
  // сторінку оплати (стандартний Purchase-флоу, без їхнього JS-віджета).
  async function startCheckout(plan: "pro" | "enterprise") {
    setCheckoutError(null);
    setCheckoutLoading(plan);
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
        headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ plan }),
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
      setCheckoutLoading(null);
    }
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

  const isActive = subscription?.status === "active";
  const isCancelledGrace =
    subscription?.status === "cancelled" &&
    subscription?.current_period_end &&
    new Date(subscription.current_period_end) > new Date();
  const hasPaidAccess = isActive || isCancelledGrace;

  // Один список замість чотирьох окремих таблиць — раніше налаштований
  // алерт узагалі не мав де "жити" в кабінеті, доводилось пам'ятати
  // фільтри вручну (2026-09-19, аудит /account).
  const allAlerts = alerts
    ? [
        ...alerts.tenderAlerts.map((a: any) => ({
          id: a.id,
          table: "email_subscriptions",
          icon: "📄",
          text: `Тендери: ${a.category ?? "усі категорії"} · ${a.region ?? "усі регіони"}`,
          freq: a.frequency,
        })),
        ...alerts.saleLotAlerts.map((a: any) => ({
          id: a.id,
          table: "sale_lot_subscriptions",
          icon: "🏛",
          text: `Продажі: ${a.selling_method ?? "усі типи"} · ${a.region ?? "усі регіони"}`,
          freq: a.frequency,
        })),
        ...alerts.saleCompanyWatches.map((a: any) => ({
          id: a.id,
          table: "sale_watches",
          icon: "🔔",
          text: `Продавець/учасник: ${a.entity_name ?? a.edrpou}`,
          freq: a.frequency,
        })),
        ...alerts.companyWatches.map((a: any) => ({
          id: a.id,
          table: "company_watches",
          icon: "🏢",
          text: `Компанія: ${a.companies?.name ?? a.company_id}`,
          freq: a.frequency,
        })),
      ]
    : [];

  return (
    <div className="page-pad" style={{ maxWidth: 1240, margin: "0 auto", padding: "60px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        TenderIntel · особистий кабінет
      </div>
      <h1 style={{ fontSize: 32, fontWeight: 500, marginBottom: 24 }}>Мій кабінет</h1>

      {/* Плитки-показники — усе, що є в кабінеті, одним поглядом; клік
          скролить і на 1.6с підсвічує відповідний блок нижче (запит
          користувача 2026-09-24: "блоки мають взаємодіяти одне з одним
          і з користувачем відразу", а не просто лежати одна під одною). */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
          gap: 10,
          marginBottom: 28,
        }}
      >
        <StatTile
          label="Тариф"
          value={TIER_LABELS[subscription?.plan] ?? "Basic"}
          sub={hasPaidAccess ? "активна" : "безкоштовний"}
          onClick={() => jumpTo("plan")}
        />
        <StatTile
          label="AI-дії"
          value={hasPaidAccess ? "∞" : `${aiUsageToday ?? 0}/5`}
          sub={hasPaidAccess ? "без обмежень" : "сьогодні"}
          onClick={() => jumpTo("plan")}
        />
        <StatTile label="Критерії пошуку" value={criteriaCount} sub="живлять дашборд" onClick={() => jumpTo("criteria")} />
        <StatTile label="Збережені тендери" value={savedTenders.length} onClick={() => jumpTo("saved-tenders")} />
        <StatTile label="У конвеєрі продажів" value={savedLots.length} onClick={() => jumpTo("saved-lots")} />
        <StatTile label="AI-чернетки" value={drafts.length} onClick={() => jumpTo("drafts")} />
        <StatTile label="Сповіщення" value={allAlerts.length} onClick={() => jumpTo("alerts")} />
      </div>

      {paymentChecking && (
        <div
          style={{
            background: "#FFF7E0",
            border: "1px solid #D8B84A",
            borderRadius: 10,
            padding: "14px 18px",
            marginBottom: 24,
            fontSize: 14,
            color: "#6B5300",
          }}
        >
          ⏳ Перевіряємо оплату… Це займає кілька секунд — сторінка оновиться сама, щойно банк підтвердить платіж.
        </div>
      )}
      {!paymentChecking && searchParams.get("payment") === "pending" && !isActive && (
        <div
          style={{
            background: "#FEF2F2",
            border: "1px solid #FCA5A5",
            borderRadius: 10,
            padding: "14px 18px",
            marginBottom: 24,
            fontSize: 14,
            color: "#991B1B",
          }}
        >
          Оплату ще не підтверджено. Якщо гроші списались, а тариф тут не оновився за кілька хвилин — напиши нам, ми
          перевіримо вручну.
        </div>
      )}
      {!paymentChecking && searchParams.get("payment") === "pending" && isActive && (
        <div
          style={{
            background: "#EFF9F3",
            border: `1px solid ${GREEN}`,
            borderRadius: 10,
            padding: "14px 18px",
            marginBottom: 24,
            fontSize: 14,
            color: GREEN,
          }}
        >
          ✓ Оплату підтверджено, тариф {TIER_LABELS[subscription?.plan] ?? ""} активний.
        </div>
      )}

      {/* Критерії пошуку — фаза 2 дашборду 2.0 (2026-09-24): живить
          розумні блоки на дашборді, окремо від email_subscriptions
          (стара анонімна розсилка, не потребує акаунту). Повна ширина —
          найважливіший і найскладніший блок, "двигун" решти. */}
      <div id="criteria" style={{ ...cardStyle, ...highlightStyle(highlightId === "criteria"), marginBottom: 20 }}>
        {userId && <SearchCriteriaSection currentUserId={userId} onCountChange={setCriteriaCount} />}
      </div>

      {/* Тижневий дайджест — власноруч зібрані тендери/лоти/компанії з
          нотатками (за проханням користувача 2026-09-19), окремо від
          конвеєра заявок нижче. */}
      {userId && (
        <div id="digest" style={{ ...cardStyle, ...highlightStyle(highlightId === "digest"), marginBottom: 20 }}>
          <DigestSection currentUserId={userId} />
        </div>
      )}

      {/* Збережені тендери + Мій конвеєр продажів — пліч-о-пліч (запит
          користувача 2026-09-24: щільні блоки на екрані, а не довгий
          вертикальний список секцій одна під одною). */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20, marginBottom: 20 }}>
      <div id="saved-tenders" style={{ ...cardStyle, ...highlightStyle(highlightId === "saved-tenders") }}>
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

      {/* Мій конвеєр Продажів — раніше кабінет знав лише про тендери,
          хоча вся сесія паритету tenders↔sales будувалась саме заради
          того, щоб Продажі були рівноправним джерелом (2026-09-19). */}
      <div id="saved-lots" style={{ ...cardStyle, ...highlightStyle(highlightId === "saved-lots") }}>
        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
          📋 Мій конвеєр Продажів {savedLots.length > 0 ? `(${savedLots.length})` : ""}
        </div>
        {savedLots.length === 0 ? (
          <div style={{ color: MUTED, fontSize: 14 }}>
            Немає лотів у конвеєрі. Натисни ★ біля будь-якого лота на{" "}
            <Link href="/sales" style={{ color: GREEN }}>сторінці Продажів</Link>, щоб додати.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column" }}>
            {savedLots.map((s: any) => {
              const l = s.sale_lots;
              if (!l) return null;
              return (
                <div
                  key={s.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 16,
                    padding: "14px 0",
                    borderBottom: `1px solid ${LINE}`,
                  }}
                >
                  <Link href={`/sales/${l.id}`} style={{ color: "#1C1B1A", textDecoration: "none", flex: 1 }}>
                    <div style={{ fontWeight: 500, fontSize: 15 }}>{l.title}</div>
                    <div style={{ color: MUTED, fontSize: 13 }}>
                      {formatMoney(l.value_amount, l.currency)}
                      {s.status ? ` · ${s.status}` : ""}
                    </div>
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </div>
      </div>

      {/* AI-чернетки + Мої сповіщення — теж пліч-о-пліч, той самий принцип */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20, marginBottom: 20 }}>
      <div id="drafts" style={{ ...cardStyle, ...highlightStyle(highlightId === "drafts") }}>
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
                  <div style={{ padding: "0 18px 18px" }}>
                    <div style={{ fontSize: 13.5, lineHeight: 1.6, color: "#1C1B1A" }}>
                      <DraftFillIn
                        text={d.draft_content}
                        onChange={(finalText) => setDraftFilled((prev) => ({ ...prev, [d.id]: finalText }))}
                      />
                    </div>
                    <div style={{ display: "flex", gap: 12, marginTop: 14, alignItems: "center" }}>
                      <button
                        onClick={() => navigator.clipboard.writeText(draftFilled[d.id] ?? d.draft_content)}
                        style={{
                          background: "white",
                          border: `1px solid ${LINE}`,
                          padding: "8px 16px",
                          borderRadius: 8,
                          fontSize: 13,
                          cursor: "pointer",
                        }}
                      >
                        Скопіювати
                      </button>
                      <span style={{ color: MUTED, fontSize: 12 }}>
                        Заповни підсвічені поля (Enter/стрілки — перехід далі), тоді копіюй
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Мої сповіщення — зведено з чотирьох таблиць (тендерні фільтри,
          фільтри Продажів, стеження за продавцем/учасником, стеження за
          компанією), раніше ніде не було видно й нема де прибрати. */}
      <div id="alerts" style={{ ...cardStyle, ...highlightStyle(highlightId === "alerts") }}>
        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
          🔔 Мої сповіщення {allAlerts.length > 0 ? `(${allAlerts.length})` : ""}
        </div>
        {alertsLoading ? (
          <div style={{ color: MUTED, fontSize: 14 }}>Завантаження...</div>
        ) : allAlerts.length === 0 ? (
          <div style={{ color: MUTED, fontSize: 14 }}>
            Нема активних сповіщень. Налаштуй фільтр-алерт на{" "}
            <Link href="/dashboard" style={{ color: GREEN }}>тендерах</Link> чи{" "}
            <Link href="/sales" style={{ color: GREEN }}>Продажах</Link>, щоб отримувати нове на пошту.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column" }}>
            {allAlerts.map((a) => (
              <div
                key={`${a.table}-${a.id}`}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 16,
                  padding: "12px 0",
                  borderBottom: `1px solid ${LINE}`,
                }}
              >
                <div style={{ fontSize: 14 }}>
                  <span style={{ marginRight: 8 }}>{a.icon}</span>
                  {a.text}
                  <span style={{ color: MUTED, fontSize: 12 }}>
                    {" "}
                    · {a.freq === "weekly" ? "раз на тиждень" : "миттєво"}
                  </span>
                </div>
                <button
                  onClick={() => removeAlert(a.table, a.id)}
                  disabled={removingAlert === a.id}
                  style={{ background: "none", border: "none", color: MUTED, cursor: "pointer", fontSize: 13, flexShrink: 0 }}
                >
                  {removingAlert === a.id ? "..." : "Прибрати"}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      </div>

      {/* Профіль і тариф — тепер завжди видно (запит користувача
          2026-09-24: "все чітко на екрані", а не заховано за розгортанням;
          це ще й головна точка апсейлу, тримати її на видноті вигідно). */}
      <div id="plan" style={{ ...cardStyle, ...highlightStyle(highlightId === "plan") }}>
        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
          Профіль і тариф
        </div>

        {(
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 20 }}>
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
                {isActive ? "Активна підписка" : isCancelledGrace ? "Скасовано — не поновиться" : "Безкоштовний тариф"}
              </div>
              {hasPaidAccess && subscription?.current_period_end && (
                <div style={{ fontSize: 13, color: MUTED }}>
                  {isCancelledGrace ? "Доступ діє до " : "Наступне списання "}
                  {new Date(subscription.current_period_end).toLocaleDateString("uk-UA")}
                </div>
              )}

              {/* Enterprise API-ключ — видається автоматично вебхуком після
                  першого підтвердженого платежу, тут лише показуємо. */}
              {hasPaidAccess && subscription?.plan === "enterprise" && (
                <div style={{ marginTop: 16, paddingTop: 16, borderTop: `1px solid ${LINE}` }}>
                  <div style={{ fontSize: 12, color: MUTED, marginBottom: 6 }}>API-ключ</div>
                  {apiKey ? (
                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <code
                        style={{
                          flex: 1,
                          background: "white",
                          border: `1px solid ${LINE}`,
                          borderRadius: 8,
                          padding: "8px 10px",
                          fontSize: 12,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {apiKey}
                      </code>
                      <button
                        onClick={() => navigator.clipboard.writeText(apiKey)}
                        style={{ background: "white", border: `1px solid ${LINE}`, borderRadius: 8, padding: "8px 12px", fontSize: 12, cursor: "pointer" }}
                      >
                        Копіювати
                      </button>
                    </div>
                  ) : (
                    <div style={{ fontSize: 12.5, color: MUTED }}>
                      Ключ видається автоматично протягом хвилини після оплати — онови сторінку.
                    </div>
                  )}
                  {/* Enterprise платить саме за "команда без обмежень" —
                      раніше нізвідки було зрозуміти, куди йти запрошувати
                      колег (посилання було лише в навбарі). */}
                  <Link
                    href="/team"
                    style={{ display: "inline-block", marginTop: 12, color: GREEN, fontSize: 13, fontWeight: 500, textDecoration: "none" }}
                  >
                    👥 Запросити команду →
                  </Link>
                </div>
              )}

              {hasPaidAccess ? (
                isActive && (
                  <div style={{ marginTop: 16, paddingTop: 16, borderTop: `1px solid ${LINE}` }}>
                    {!cancelConfirming ? (
                      <button
                        onClick={() => setCancelConfirming(true)}
                        style={{ background: "none", border: "none", color: "#991B1B", fontSize: 13, cursor: "pointer", padding: 0 }}
                      >
                        Скасувати підписку
                      </button>
                    ) : (
                      <div>
                        <div style={{ fontSize: 13, marginBottom: 10 }}>
                          Доступ лишиться до кінця оплаченого періоду, далі картку більше не спишуть. Точно скасувати?
                        </div>
                        <div style={{ display: "flex", gap: 8 }}>
                          <button
                            onClick={cancelSubscription}
                            disabled={cancelLoading}
                            style={{
                              background: "#991B1B",
                              color: "white",
                              border: "none",
                              borderRadius: 8,
                              padding: "8px 16px",
                              fontSize: 13,
                              fontWeight: 500,
                              cursor: "pointer",
                            }}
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
                    {checkoutLoading === "pro" ? "Зачекай..." : "Перейти на Pro — 899 ₴/міс"}
                  </button>
                  <button
                    onClick={() => startCheckout("enterprise")}
                    disabled={checkoutLoading !== null}
                    style={{
                      background: "#0F2A1D",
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
                    {checkoutLoading === "enterprise" ? "Зачекай..." : "Оформити Enterprise — 3 900 ₴/міс"}
                  </button>
                  {checkoutError && (
                    <div style={{ color: "#991B1B", fontSize: 13 }}>{checkoutError}</div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Історія платежів — для бухгалтерії/звітності ФОП хоча б дата,
            сума й статус кожного списання; повноцінні PDF-рахунки —
            окрема більша задача, поки нема. */}
        {paymentHistory.length > 0 && (
          <div style={{ marginTop: 20 }}>
            <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
              Історія платежів
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              {paymentHistory.map((p, i) => (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 12,
                    padding: "10px 0",
                    borderBottom: `1px solid ${LINE}`,
                    fontSize: 13.5,
                  }}
                >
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
      </div>
    </div>
  );
}
