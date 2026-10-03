"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { useCountUp } from "@/app/animHooks";
import PulseDots from "@/app/Loader";
import DigestButton from "@/app/DigestButton";
import { useNewItemHighlight } from "@/app/useNewItemHighlight";
import { track } from "@/lib/track";
import DraftFillIn from "@/app/DraftFillIn";
import SmartBlocks from "./SmartBlocks";

type Tender = {
  id: string;
  title: string;
  category: string | null;
  cpv_code: string | null;
  estimated_value: number | null;
  currency: string | null;
  status: string | null;
  date_published: string | null;
  deadline: string | null;
  buyer_id: string | null;
  buyers: { name: string; region: string | null } | null;
};

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

const STATUS_LABELS: Record<string, string> = {
  "draft": "Чернетка",
  "active": "Активний",
  "active.enquiries": "Прийом запитань",
  "active.tendering": "Прийом заявок",
  "active.auction": "Аукціон",
  "active.qualification": "Кваліфікація",
  "active.awarded": "Визначено переможця",
  "complete": "Завершено",
  "cancelled": "Скасовано",
  "unsuccessful": "Не відбувся",
};

const PROCUREMENT_TYPE_LABELS: Record<string, string> = {
  "aboveThreshold": "Відкриті торги",
  "aboveThresholdEU": "Відкриті торги (ЄС)",
  "aboveThresholdUA": "Відкриті торги (нац.)",
  "belowThreshold": "Спрощена закупівля",
  "reporting": "Звіт про пряму закупівлю",
  "negotiation": "Переговорна процедура",
  "negotiation.quick": "Переговорна процедура (термінова)",
  "priceQuotation": "Запит цінових пропозицій",
  "closeFrameworkAgreementUA": "Рамкова угода",
};

function procurementTypeLabel(type: string | null): string | null {
  if (!type) return null;
  return PROCUREMENT_TYPE_LABELS[type] ?? type;
}

// Ці типи процедур не мають відкритого аукціону — це прямі закупівлі/звіти,
// а не конкурентні торги
const NO_AUCTION_TYPES = ["reporting", "negotiation", "negotiation.quick"];

function hasAuction(type: string | null): boolean {
  return type ? !NO_AUCTION_TYPES.includes(type) : true;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("uk-UA", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

type StagePeriod = { startDate?: string; endDate?: string } | null;

function buildStageTimeline(stages: any) {
  const now = Date.now();
  const items: { key: string; label: string; period: StagePeriod; applicable: boolean }[] = [
    { key: "enquiry", label: "Прийом запитань", period: stages?.enquiryPeriod, applicable: true },
    { key: "tendering", label: "Прийом заявок", period: stages?.tenderPeriod, applicable: true },
    { key: "auction", label: "Аукціон", period: stages?.auctionPeriod, applicable: hasAuction(stages?.procurementMethodType) },
    { key: "qualification", label: "Кваліфікація", period: stages?.qualificationPeriod, applicable: true },
    { key: "award", label: "Визначення переможця", period: stages?.awardPeriod, applicable: true },
  ];

  return items.map((item) => {
    const start = item.period?.startDate ? new Date(item.period.startDate).getTime() : null;
    const end = item.period?.endDate ? new Date(item.period.endDate).getTime() : null;
    let stageStatus: "done" | "current" | "upcoming" | "unknown" = "unknown";
    if (start != null && end != null) {
      if (now > end) stageStatus = "done";
      else if (now >= start) stageStatus = "current";
      else stageStatus = "upcoming";
    } else if (end != null) {
      stageStatus = now > end ? "done" : "upcoming";
    }
    return { ...item, stageStatus };
  });
}

function statusLabel(status: string | null): string {
  if (!status) return "—";
  return STATUS_LABELS[status] ?? status;
}

function deadlineInfo(deadline: string | null): { text: string; color: string; bg: string } | null {
  if (!deadline) return null;
  const diffMs = new Date(deadline).getTime() - Date.now();
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  if (days < 0) return { text: "Дедлайн минув", color: MUTED, bg: GRAY_BG };
  if (days === 0) return { text: "Сьогодні дедлайн", color: "#991B1B", bg: "#FEF2F2" };
  if (days <= 2) return { text: `${days} дн. до дедлайну`, color: "#991B1B", bg: "#FEF2F2" };
  if (days <= 7) return { text: `${days} дн. до дедлайну`, color: "#92400E", bg: "#FFFBEB" };
  return { text: `${days} дн. до дедлайну`, color: MUTED, bg: GRAY_BG };
}

function formatDate(d: string | null | undefined): string | null {
  if (!d) return null;
  return new Date(d).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

// Визначає поточну стадію серед періодів тендеру, щоб підсвітити її в таймлайні
function currentStageKey(status: string | null): string {
  if (!status) return "";
  if (status === "draft") return "enquiry";
  if (status === "active.enquiries") return "enquiry";
  if (status === "active.tendering" || status === "active") return "tendering";
  if (status === "active.auction") return "auction";
  if (status === "active.qualification") return "qualification";
  if (status === "active.awarded") return "award";
  return "done"; // complete / cancelled / unsuccessful
}

const NON_PREVIEWABLE_EXT = [".p7s", ".zip", ".rar", ".7z", ".sig", ".dat"];

function isPreviewable(title: string): boolean {
  const lower = (title ?? "").toLowerCase();
  return !NON_PREVIEWABLE_EXT.some((ext) => lower.endsWith(ext));
}

export default function DashboardPage() {
  const { isNew: isNewTender, fadeStarted: newTenderFadeStarted } = useNewItemHighlight("tender-intel:seen:tenders");
  const [tenders, setTenders] = useState<Tender[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [categories, setCategories] = useState<string[]>([]);
  const [regions, setRegions] = useState<string[]>([]);

  const [category, setCategory] = useState("");
  const [region, setRegion] = useState("");
  const [minValue, setMinValue] = useState("");
  const [search, setSearch] = useState("");
  const [activeOnly, setActiveOnly] = useState(true);
  const [page, setPage] = useState(0);
  const [filteredCount, setFilteredCount] = useState(0);
  const PAGE_SIZE = 30;
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [favorites, setFavorites] = useState<string[]>([]);
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);

  const [subEmail, setSubEmail] = useState("");
  const [subFrequency, setSubFrequency] = useState<"instant" | "weekly">("instant");
  const [subStatus, setSubStatus] = useState<"idle" | "saving" | "done" | "error">("idle");

  useEffect(() => {
    track("dashboard_view");
  }, []);

  useEffect(() => {
    // ROADMAP-06: обрані тепер в акаунті (saved_tenders), не в localStorage —
    // видно з будь-якого пристрою. RLS сам обмежує до власних записів.
    supabase
      .from("saved_tenders")
      .select("tender_id")
      .then(({ data }) => setFavorites((data ?? []).map((r: any) => r.tender_id)));
  }, []);

  async function toggleFavorite(tenderId: string) {
    if (favorites.includes(tenderId)) {
      setFavorites((prev) => prev.filter((id) => id !== tenderId));
      await supabase.from("saved_tenders").delete().eq("tender_id", tenderId);
    } else {
      setFavorites((prev) => [...prev, tenderId]);
      await supabase.from("saved_tenders").insert({ tender_id: tenderId });
    }
  }

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [analytics, setAnalytics] = useState<Record<string, any>>({});
  const [analyticsLoading, setAnalyticsLoading] = useState<string | null>(null);
  // "Хто зазвичай конкурує в цій категорії" (2026-09-30) — кешується по
  // category, не по tender.id: багато тендерів ділять одну категорію,
  // немає сенсу питати get_category_competitors по кілька разів.
  const [competitors, setCompetitors] = useState<Record<string, any[]>>({});
  const [documents, setDocuments] = useState<Record<string, any[]>>({});
  const [stages, setStages] = useState<Record<string, any>>({});
  const [winners, setWinners] = useState<Record<string, any>>({});
  const [notes, setNotes] = useState<Record<string, any[]>>({});
  const [noteDraft, setNoteDraft] = useState<Record<string, { author: string; text: string }>>({});
  const [previewDoc, setPreviewDoc] = useState<{ url: string; title: string } | null>(null);

  async function addNote(tenderId: string) {
    const draft = noteDraft[tenderId];
    if (!draft?.author || !draft?.text) return;
    const { error } = await supabase.from("tender_notes").insert({
      tender_id: tenderId,
      author_name: draft.author,
      note_text: draft.text,
    });
    if (!error) {
      const { data: notesData } = await supabase
        .from("tender_notes")
        .select("*")
        .eq("tender_id", tenderId)
        .order("created_at", { ascending: false });
      setNotes((prev) => ({ ...prev, [tenderId]: notesData ?? [] }));
      setNoteDraft((prev) => ({ ...prev, [tenderId]: { author: draft.author, text: "" } }));
    }
  }

  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [draftLoading, setDraftLoading] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  // Фінальний текст з підставленими в поля значеннями (DraftFillIn) —
  // саме його копіюємо, а не сирий шаблон з плейсхолдерами "[...]".
  const [draftFilled, setDraftFilled] = useState<Record<string, string>>({});

  const [docAnalysis, setDocAnalysis] = useState<Record<string, any>>({});
  const [docAnalysisLoading, setDocAnalysisLoading] = useState<string | null>(null);
  const [docAnalysisError, setDocAnalysisError] = useState<string | null>(null);

  async function generateDraft(tenderId: string) {
    track("generate_draft_click", { tenderId });
    setDraftLoading(tenderId);
    setDraftError(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch("/api/generate-draft", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          // Токен — щоб роут міг привʼязати чернетку до акаунту (ai_bid_drafts).
          // Без сесії теж працює, просто не зберігає — генерація не залежить
          // від цього, тільки історія в кабінеті.
          ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({ tenderId }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Помилка генерації");
      track("generate_draft_success", { tenderId });
      setDrafts((prev) => ({ ...prev, [tenderId]: body.draft }));
    } catch (err: any) {
      track("generate_draft_error", { tenderId, message: err.message });
      setDraftError(err.message);
    } finally {
      setDraftLoading(null);
    }
  }

  async function analyzeDocuments(tenderId: string) {
    track("analyze_documents_click", { tenderId });
    setDocAnalysisLoading(tenderId);
    setDocAnalysisError(null);
    try {
      const res = await fetch("/api/analyze-documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenderId }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Помилка аналізу");
      track("analyze_documents_success", { tenderId, cached: body.cached });
      setDocAnalysis((prev) => ({ ...prev, [tenderId]: body.analysis }));
    } catch (err: any) {
      track("analyze_documents_error", { tenderId, message: err.message });
      setDocAnalysisError(err.message);
    } finally {
      setDocAnalysisLoading(null);
    }
  }

  async function toggleExpand(tender: Tender) {
    if (expandedId === tender.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(tender.id);

    if (!documents[tender.id]) {
      // Документи й стадії тендеру не зберігаються в базі — тягнемо наживо
      // з Prozorro через наш проксі-роут (CORS на боці Prozorro).
      const res = await fetch(`/api/tender-live-details?tenderId=${tender.id}`);
      const raw = res.ok ? await res.json() : {};
      const docs = raw.documents ?? [];
      setDocuments((prev) => ({ ...prev, [tender.id]: docs }));
      setStages((prev) => ({
        ...prev,
        [tender.id]: {
          tenderID: raw.tenderID ?? null,
          procurementMethodType: raw.procurementMethodType ?? null,
          status: raw.status ?? null,
          enquiryPeriod: raw.enquiryPeriod ?? null,
          tenderPeriod: raw.tenderPeriod ?? null,
          auctionPeriod: raw.auctionPeriod ?? null,
          qualificationPeriod: raw.qualificationPeriod ?? null,
          awardPeriod: raw.awardPeriod ?? null,
        },
      }));
    }

    if (!tender.buyer_id || analytics[tender.buyer_id]) return;

    setAnalyticsLoading(tender.buyer_id);
    const { data, error } = await supabase.rpc("get_buyer_analytics", { p_buyer_id: tender.buyer_id });
    if (!error && data && data[0]) {
      setAnalytics((prev) => ({ ...prev, [tender.buyer_id!]: data[0] }));
    }
    setAnalyticsLoading(null);

    if (tender.category && !competitors[tender.category]) {
      const { data: compData } = await supabase.rpc("get_category_competitors", { p_category: tender.category });
      if (compData) setCompetitors((prev) => ({ ...prev, [tender.category!]: compData }));
    }

    if (!winners[tender.id]) {
      const { data: winnerData } = await supabase.rpc("get_tender_winner", { p_tender_id: tender.id });
      setWinners((prev) => ({ ...prev, [tender.id]: winnerData && winnerData[0] ? winnerData[0] : null }));
    }

    if (!notes[tender.id]) {
      const { data: notesData } = await supabase
        .from("tender_notes")
        .select("*")
        .eq("tender_id", tender.id)
        .order("created_at", { ascending: false });
      setNotes((prev) => ({ ...prev, [tender.id]: notesData ?? [] }));
    }
  }

  useEffect(() => {
    loadFilters();
  }, []);

  async function loadFilters() {
    // count: "estimated" (2026-09-25) — "exact" по всій tenders (141К+)
    // без фільтрів займав 3.4с напряму до бази, надто близько до межі
    // timeout PostgREST, той самий клас проблеми, що зламав /sales.
    const { count, error: countError } = await supabase.from("tenders").select("*", { count: "estimated", head: true });
    if (countError) {
      console.error("Count error:", countError);
      setErrorMsg(countError.message + (countError.hint ? ` (${countError.hint})` : ""));
    }
    setTotalCount(count ?? 0);

    const { data: catData } = await supabase.rpc("get_distinct_categories");
    // За абеткою для зручного пошуку в випадаючому списку — RPC сортує за
    // популярністю (потрібно деінде, напр. /trends), тут це лише порядок
    // показу, не впливає на сам фільтр.
    setCategories((catData ?? []).map((r: any) => r.category as string).sort((a, b) => a.localeCompare(b, "uk")));

    const { data: regionData } = await supabase.rpc("get_distinct_regions");
    setRegions((regionData ?? []).map((r: any) => r.region));
  }

  async function loadTenders() {
    setLoading(true);
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    let query = supabase
      .from("tenders")
      // !inner — щоб .eq("buyers.region", ...) нижче реально фільтрував (без
      // !inner PostgREST ігнорує filter на embedded resource)
      // count: "estimated" — те саме: дефолтний (без фільтрів) вигляд
      // цього списку рахував би COUNT(*) по join tenders×buyers (3.7с
      // напряму до бази) на КОЖЕН візит /dashboard, найважливішу
      // сторінку продукту.
      .select("id, title, category, cpv_code, estimated_value, currency, status, date_published, deadline, buyer_id, buyers!inner(name, region)", {
        count: "estimated",
      })
      .order("date_published", { ascending: false, nullsFirst: false })
      .range(from, to);

    if (category) query = query.eq("category", category);
    if (region) query = query.eq("buyers.region", region);
    if (minValue) query = query.gte("estimated_value", Number(minValue));
    if (search) query = query.ilike("title", `%${search}%`);
    if (activeOnly) query = query.not("status", "in", "(complete,cancelled,unsuccessful)");

    const { data, error, count } = await query;
    if (error) {
      console.error("Supabase error:", error);
      setErrorMsg(error.message + (error.hint ? ` (${error.hint})` : ""));
    } else {
      setErrorMsg(null);
    }
    if (!error && data) setTenders(data as any);
    if (count != null) setFilteredCount(count);
    setLoading(false);
  }

  useEffect(() => {
    if (page === 0) loadTenders();
    else setPage(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, region, minValue, activeOnly]);

  useEffect(() => {
    const t = setTimeout(() => {
      if (page === 0) loadTenders();
      else setPage(0);
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  useEffect(() => {
    loadTenders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  async function subscribe() {
    if (!subEmail || !subEmail.includes("@")) {
      setSubStatus("error");
      return;
    }
    setSubStatus("saving");
    const { error } = await supabase.from("email_subscriptions").insert({
      email: subEmail,
      category: category || null,
      region: region || null,
      min_value: minValue ? Number(minValue) : null,
      frequency: subFrequency,
    });
    setSubStatus(error ? "error" : "done");
  }

  // Регіон тепер фільтрується на сервері (query.eq("buyers.region", ...)
  // вище) — тут лишається тільки клієнтський фільтр "обрані" (localStorage,
  // за визначенням не може бути на сервері).
  const visibleTenders = tenders.filter((t) => (showFavoritesOnly ? favorites.includes(t.id) : true));

  const animatedTotal = useCountUp(totalCount, 700);

  return (
    <div className="page-pad" style={{ maxWidth: 1400, margin: "0 auto", padding: "60px 24px" }}>
      {/* Заголовок з великою тонкою цифрою — фірмовий стиль */}
      <div style={{ marginBottom: 56 }}>
        <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
          TenderIntel · живий моніторинг
        </div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 20 }}>
          <div style={{ fontWeight: 100, fontSize: "clamp(48px, 8vw, 96px)", letterSpacing: -2, lineHeight: 1, fontVariantNumeric: "tabular-nums" }}>
            {totalCount !== null ? animatedTotal.toLocaleString("uk-UA") : "…"}
          </div>
          <div style={{ color: MUTED, fontSize: 15, paddingBottom: 8 }}>тендерів у базі</div>
        </div>
      </div>

      {/* Фільтри — перемикачі (Обрані/Тільки дійсні) одразу біля категорії/
          регіону, компактною групою на початку рядка, а не в кінці за
          розтяжним полем пошуку: так уся група "категорія+регіон+перемикачі"
          лишається разом на одному рядку, а на власний рядок за потреби йде
          лише вільний текстовий пошук (природно, не як самотня кнопка). */}
      <div
        style={{
          display: "flex",
          gap: 16,
          flexWrap: "wrap",
          padding: "20px 0",
          borderTop: `1px solid ${LINE}`,
          borderBottom: `1px solid ${LINE}`,
          marginBottom: 32,
        }}
      >
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          style={narrowSelectStyle}
        >
          <option value="">Усі категорії</option>
          {categories.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>

        <select
          value={region}
          onChange={(e) => setRegion(e.target.value)}
          style={narrowSelectStyle}
        >
          <option value="">Усі регіони</option>
          {regions.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>

        <button
          onClick={() => setShowFavoritesOnly((v) => !v)}
          style={{
            ...selectStyle,
            padding: "8px 12px",
            fontSize: 13,
            cursor: "pointer",
            whiteSpace: "nowrap",
            background: showFavoritesOnly ? GREEN : "white",
            color: showFavoritesOnly ? "white" : "#1C1B1A",
            borderColor: showFavoritesOnly ? GREEN : LINE,
          }}
        >
          ★ Обрані {favorites.length > 0 ? `(${favorites.length})` : ""}
        </button>

        <button
          onClick={() => setActiveOnly((v) => !v)}
          style={{
            ...selectStyle,
            padding: "8px 12px",
            fontSize: 13,
            cursor: "pointer",
            whiteSpace: "nowrap",
            background: activeOnly ? GREEN : "white",
            color: activeOnly ? "white" : "#1C1B1A",
            borderColor: activeOnly ? GREEN : LINE,
          }}
        >
          ✓ Тільки дійсні
        </button>

        <input
          placeholder="Мін. сума, ₴"
          value={minValue}
          onChange={(e) => setMinValue(e.target.value)}
          style={{ ...selectStyle, width: 130 }}
        />

        <input
          placeholder="Пошук за назвою..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ ...selectStyle, flex: 1, minWidth: 160 }}
        />
      </div>

      <SmartBlocks favorites={favorites} onToggleFavorite={toggleFavorite} />

      {/* Список тендерів — суцільне продовження стрічки після маркера-
          розділювача зі SmartBlocks (2026-09-25), без окремого якоря. */}
      {errorMsg && (
        <div style={{ background: "#FEF2F2", border: "1px solid #FCA5A5", color: "#991B1B", padding: "16px 20px", borderRadius: 8, marginBottom: 24, fontSize: 14 }}>
          Помилка запиту: {errorMsg}
        </div>
      )}
      {loading ? (
        <div style={{ color: MUTED, padding: "40px 0" }}>Завантаження...</div>
      ) : visibleTenders.length === 0 ? (
        <div style={{ color: MUTED, padding: "40px 0" }}>Тендерів за цими фільтрами не знайдено.</div>
      ) : (
        <div>
          {visibleTenders.map((t) => (
            <div
              key={t.id}
              style={{
                borderBottom: `1px solid ${LINE}`,
                background: isNewTender(t.date_published) && !newTenderFadeStarted ? "#EFF9F3" : "transparent",
                transition: "background 1.2s ease",
              }}
            >
              <div
                className="row-collapse"
                style={{
                  display: "grid",
                  gridTemplateColumns: "32px 1fr 180px 160px",
                  gap: 20,
                  padding: "22px 0",
                  alignItems: "center",
                }}
              >
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleFavorite(t.id);
                  }}
                  style={{
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    fontSize: 18,
                    color: favorites.includes(t.id) ? "#D4A017" : LINE,
                    padding: 0,
                  }}
                  title="Додати в обране"
                >
                  ★
                </button>
                <div onClick={() => toggleExpand(t)} style={{ cursor: "pointer" }}>
                  <div style={{ fontWeight: 500, fontSize: 16, marginBottom: 6 }}>{t.title}</div>
                  <div style={{ color: MUTED, fontSize: 13, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span>
                      {t.buyers?.name ?? "Невідомий замовник"} · {t.buyers?.region ?? "—"}
                      {t.cpv_code ? ` · CPV ${t.cpv_code}` : ""}
                    </span>
                    {deadlineInfo(t.deadline) && (
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          padding: "3px 9px",
                          borderRadius: 100,
                          background: deadlineInfo(t.deadline)!.bg,
                          color: deadlineInfo(t.deadline)!.color,
                        }}
                      >
                        {deadlineInfo(t.deadline)!.text}
                      </span>
                    )}
                  </div>
                </div>
                <div onClick={() => toggleExpand(t)} style={{ fontWeight: 500, cursor: "pointer" }}>
                  {formatMoney(t.estimated_value, t.currency)}
                </div>
                <div onClick={() => toggleExpand(t)} style={{ cursor: "pointer" }}>
                  <span
                    style={{
                      fontSize: 12,
                      padding: "4px 10px",
                      borderRadius: 100,
                      background: GRAY_BG,
                      color: "#1C1B1A",
                      fontWeight: 500,
                    }}
                  >
                    {statusLabel(t.status)}
                  </span>
                </div>
              </div>

              {expandedId === t.id && (
                <div style={{ background: GRAY_BG, borderRadius: 12, padding: "24px 28px", marginBottom: 20 }}>
                  {/* Лінк на оригінальний тендер на Prozorro + повну сторінку тендера в нас */}
                  <div style={{ marginBottom: 20, display: "flex", gap: 10, flexWrap: "wrap" }}>
                    {stages[t.id]?.tenderID && (
                      <a
                        href={`https://prozorro.gov.ua/tender/${stages[t.id].tenderID}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          color: GREEN,
                          fontSize: 13,
                          fontWeight: 500,
                          textDecoration: "none",
                          background: "white",
                          border: `1px solid ${LINE}`,
                          borderRadius: 100,
                          padding: "6px 14px",
                        }}
                      >
                        Переглянути на Prozorro ↗
                      </a>
                    )}
                    <Link
                      href={`/tenders/${t.id}`}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        color: "#1C1B1A",
                        fontSize: 13,
                        fontWeight: 500,
                        textDecoration: "none",
                        background: "white",
                        border: `1px solid ${LINE}`,
                        borderRadius: 100,
                        padding: "6px 14px",
                      }}
                    >
                      Повна сторінка тендера (учасники, графік цін) →
                    </Link>
                    <DigestButton entityType="tender" entityId={t.id} size="compact" />
                  </div>

                  {/* Стадії тендеру — компактна горизонтальна шкала */}
                  {stages[t.id] && (
                    <div style={{ marginBottom: 28, paddingBottom: 24, borderBottom: `1px solid ${LINE}` }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
                        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500 }}>
                          Стадії тендеру
                        </div>
                        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                          {procurementTypeLabel(stages[t.id].procurementMethodType) && (
                            <span style={{ fontSize: 12, color: MUTED, background: "white", border: `1px solid ${LINE}`, padding: "4px 10px", borderRadius: 100 }}>
                              {procurementTypeLabel(stages[t.id].procurementMethodType)}
                            </span>
                          )}
                          <span
                            style={{
                              fontSize: 12,
                              fontWeight: 600,
                              padding: "4px 10px",
                              borderRadius: 100,
                              background: hasAuction(stages[t.id].procurementMethodType) ? "#EFF9F3" : GRAY_BG,
                              color: hasAuction(stages[t.id].procurementMethodType) ? GREEN : MUTED,
                            }}
                          >
                            {hasAuction(stages[t.id].procurementMethodType) ? "З аукціоном" : "Без аукціону"}
                          </span>
                        </div>
                      </div>

                      {(() => {
                        const stageList = [
                          { key: "enquiry", label: "Запитання", period: stages[t.id].enquiryPeriod },
                          { key: "tendering", label: "Заявки", period: stages[t.id].tenderPeriod },
                          ...(hasAuction(stages[t.id].procurementMethodType)
                            ? [{ key: "auction", label: "Аукціон", period: stages[t.id].auctionPeriod }]
                            : []),
                          { key: "qualification", label: "Кваліфікація", period: stages[t.id].qualificationPeriod },
                          { key: "award", label: "Переможець", period: stages[t.id].awardPeriod },
                        ];
                        const activeKey = currentStageKey(stages[t.id].status);
                        const activeIdx = stageList.findIndex((s) => s.key === activeKey);
                        const hasAnyDates = stageList.some((s) => s.period?.startDate || s.period?.endDate);

                        if (!hasAnyDates) {
                          return (
                            <div style={{ fontSize: 13, color: MUTED, background: "white", border: `1px solid ${LINE}`, borderRadius: 8, padding: "12px 16px" }}>
                              Prozorro не публікує дати стадій для цієї процедури — найімовірніше, це пряма закупівля
                              без конкурентних торгів, де немає етапів "запитання → заявки → аукціон".
                            </div>
                          );
                        }

                        return (
                          <div>
                            {/* Сама горизонтальна шкала — один тонкий рядок */}
                            <div style={{ display: "flex", gap: 4, marginBottom: 8 }}>
                              {stageList.map((s, idx) => {
                                const isDone = activeIdx >= 0 && idx < activeIdx;
                                const isCurrent = idx === activeIdx;
                                return (
                                  <div
                                    key={s.key}
                                    style={{
                                      flex: 1,
                                      height: 8,
                                      borderRadius: 4,
                                      background: isCurrent ? GREEN : isDone ? "#9FC7AE" : LINE,
                                    }}
                                  />
                                );
                              })}
                            </div>

                            {/* Підписи й дати — компактно, в один горизонтальний ряд */}
                            <div style={{ display: "flex", gap: 4 }}>
                              {stageList.map((s, idx) => {
                                const isCurrent = idx === activeIdx;
                                const start = formatDate(s.period?.startDate);
                                const end = formatDate(s.period?.endDate);
                                return (
                                  <div key={s.key} style={{ flex: 1, minWidth: 0 }}>
                                    <div
                                      style={{
                                        fontWeight: isCurrent ? 600 : 500,
                                        fontSize: 12,
                                        color: isCurrent ? "#1C1B1A" : MUTED,
                                        whiteSpace: "nowrap",
                                        overflow: "hidden",
                                        textOverflow: "ellipsis",
                                      }}
                                    >
                                      {s.label}
                                    </div>
                                    <div style={{ fontSize: 10, color: MUTED, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                                      {end ?? start ?? "—"}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
                    Аналітика замовника
                  </div>
                  {analyticsLoading === t.buyer_id ? (
                    <div style={{ color: MUTED, fontSize: 14 }}>Рахую...</div>
                  ) : t.buyer_id && analytics[t.buyer_id] ? (
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 28, marginBottom: 28 }}>
                        <div
                          style={{
                            width: 88,
                            height: 88,
                            borderRadius: "50%",
                            border: `4px solid ${
                              analytics[t.buyer_id].win_score >= 60
                                ? GREEN
                                : analytics[t.buyer_id].win_score >= 35
                                ? "#D4A017"
                                : "#B44"
                            }`,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            flexDirection: "column",
                            flexShrink: 0,
                          }}
                        >
                          <div style={{ fontWeight: 600, fontSize: 24 }}>{analytics[t.buyer_id].win_score}</div>
                          <div style={{ fontSize: 9, color: MUTED, textTransform: "uppercase" }}>Win Score</div>
                        </div>
                        <div>
                          <div style={{ fontSize: 12, color: MUTED, textTransform: "uppercase", marginBottom: 4 }}>
                            Рекомендована ставка
                          </div>
                          <div style={{ fontWeight: 100, fontSize: 32 }}>
                            {t.estimated_value && analytics[t.buyer_id].avg_discount_pct != null
                              ? formatMoney(
                                  t.estimated_value * (1 - analytics[t.buyer_id].avg_discount_pct / 100),
                                  t.currency
                                )
                              : "— недостатньо даних"}
                          </div>
                          <div style={{ fontSize: 12, color: MUTED }}>
                            на основі типової знижки переможців у цього замовника
                          </div>
                        </div>
                      </div>

                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 24 }}>
                        <div>
                          <div style={{ fontWeight: 100, fontSize: 36 }}>{analytics[t.buyer_id].total_tenders}</div>
                          <div style={{ color: MUTED, fontSize: 12 }}>тендерів всього</div>
                        </div>
                        <div>
                          <div style={{ fontWeight: 100, fontSize: 36 }}>{analytics[t.buyer_id].unique_winners}</div>
                          <div style={{ color: MUTED, fontSize: 12 }}>різних переможців</div>
                        </div>
                        <div>
                          <div style={{ fontWeight: 100, fontSize: 36 }}>{analytics[t.buyer_id].avg_bidders ?? "—"}</div>
                          <div style={{ color: MUTED, fontSize: 12 }}>учасників в середньому</div>
                        </div>
                        <div>
                          <div style={{ fontWeight: 100, fontSize: 36 }}>
                            {analytics[t.buyer_id].avg_discount_pct != null ? `${analytics[t.buyer_id].avg_discount_pct}%` : "—"}
                          </div>
                          <div style={{ color: MUTED, fontSize: 12 }}>типова знижка переможця</div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div style={{ color: MUTED, fontSize: 14 }}>Даних недостатньо для аналітики.</div>
                  )}
                  {t.buyer_id && analytics[t.buyer_id] && analytics[t.buyer_id].total_tenders > 1 && (
                    <div style={{ marginTop: 16, fontSize: 13, color: MUTED }}>
                      {analytics[t.buyer_id].unique_winners / analytics[t.buyer_id].total_tenders < 0.5
                        ? "⚠️ Схоже на \"закритого\" замовника — невелика кількість різних переможців відносно кількості тендерів."
                        : "Замовник регулярно змінює переможців — конкуренція відкрита."}
                    </div>
                  )}
                  {/* "Надійність замовника" (2026-09-30) — % власних
                      тендерів, скасованих уже після подання заявок. Той
                      самий reliability_flag, що на /buyer/[id]. */}
                  {t.buyer_id && analytics[t.buyer_id]?.reliability_flag && analytics[t.buyer_id].reliability_flag !== "reliable" && (
                    <div
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                        marginTop: 10,
                        background: analytics[t.buyer_id].reliability_flag === "risky" ? "#FBEEEE" : "#FBF6E8",
                        color: analytics[t.buyer_id].reliability_flag === "risky" ? "#B33" : "#8A6D1F",
                        fontSize: 12.5,
                        fontWeight: 500,
                        padding: "6px 14px",
                        borderRadius: 100,
                      }}
                    >
                      <span>{analytics[t.buyer_id].reliability_flag === "risky" ? "🔴" : "🟡"}</span>
                      <span>
                        {analytics[t.buyer_id].reliability_flag === "risky" ? "Часто скасовує тендери" : "Підвищений ризик скасувань"}
                        {analytics[t.buyer_id].cancel_pct != null && ` — ${analytics[t.buyer_id].cancel_pct}%`}
                      </span>
                    </div>
                  )}

                  {/* "Хто зазвичай конкурує в цій категорії" (2026-09-30) —
                      склад учасників саме цього тендеру ще прихований до
                      кваліфікації/аукціону, тому показуємо історичну
                      статистику по категорії загалом. */}
                  {t.category && competitors[t.category] && competitors[t.category].length > 0 && (
                    <div style={{ marginTop: 24, paddingTop: 24, borderTop: `1px solid ${LINE}` }}>
                      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 4 }}>
                        Хто зазвичай конкурує в цій категорії
                      </div>
                      <div style={{ color: MUTED, fontSize: 12.5, marginBottom: 14 }}>
                        Склад учасників саме цього тендеру ще прихований — це найактивніші гравці за всю історію тендерів такої категорії.
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {competitors[t.category].map((c: any) => (
                          <div key={c.company_id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, fontSize: 13.5 }}>
                            <span style={{ color: "#1C1B1A" }}>{c.company_name}</span>
                            <span style={{ color: MUTED, whiteSpace: "nowrap" }}>
                              {c.total_wins}/{c.total_bids} перемог ({c.win_rate}%)
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Як переміг переможець */}
                  {winners[t.id] && (
                    <div style={{ marginTop: 24, paddingTop: 24, borderTop: `1px solid ${LINE}` }}>
                      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
                        Як переміг переможець
                      </div>
                      <div style={{ fontWeight: 500, fontSize: 16, marginBottom: 8 }}>{winners[t.id].company_name}</div>
                      <div style={{ display: "flex", gap: 32, flexWrap: "wrap" }}>
                        <div>
                          <div style={{ fontWeight: 100, fontSize: 24 }}>
                            {formatMoney(winners[t.id].bid_amount, t.currency)}
                          </div>
                          <div style={{ color: MUTED, fontSize: 12 }}>
                            переможна ставка {winners[t.id].discount_pct != null ? `(знижка ${winners[t.id].discount_pct}%)` : ""}
                          </div>
                        </div>
                        <div>
                          <div style={{ fontWeight: 100, fontSize: 24 }}>{winners[t.id].total_wins ?? "—"}</div>
                          <div style={{ color: MUTED, fontSize: 12 }}>перемог всього в компанії</div>
                        </div>
                        <div>
                          <div style={{ fontWeight: 100, fontSize: 24 }}>{winners[t.id].top_category ?? "—"}</div>
                          <div style={{ color: MUTED, fontSize: 12 }}>їхня топ-категорія</div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Командні нотатки */}
                  <div style={{ marginTop: 24, paddingTop: 24, borderTop: `1px solid ${LINE}` }}>
                    <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
                      Нотатки команди
                    </div>
                    {(notes[t.id] ?? []).map((n) => (
                      <div key={n.id} style={{ marginBottom: 10, fontSize: 14 }}>
                        <span style={{ fontWeight: 500 }}>{n.author_name}:</span>{" "}
                        <span style={{ color: "#1C1B1A" }}>{n.note_text}</span>
                      </div>
                    ))}
                    <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
                      <input
                        placeholder="Твоє імʼя"
                        value={noteDraft[t.id]?.author ?? ""}
                        onChange={(e) =>
                          setNoteDraft((prev) => ({ ...prev, [t.id]: { author: e.target.value, text: prev[t.id]?.text ?? "" } }))
                        }
                        style={{ ...selectStyle, width: 140 }}
                      />
                      <input
                        placeholder="Нотатка..."
                        value={noteDraft[t.id]?.text ?? ""}
                        onChange={(e) =>
                          setNoteDraft((prev) => ({ ...prev, [t.id]: { author: prev[t.id]?.author ?? "", text: e.target.value } }))
                        }
                        style={{ ...selectStyle, flex: 1, minWidth: 160 }}
                      />
                      <button
                        onClick={() => addNote(t.id)}
                        style={{ background: GREEN, color: "white", border: "none", padding: "10px 18px", borderRadius: 8, fontSize: 13, cursor: "pointer" }}
                      >
                        Додати
                      </button>
                    </div>
                  </div>

                  {/* AI-аналіз документів тендеру — читає реальний зміст, не тільки метадані */}
                  {documents[t.id] && documents[t.id].length > 0 && (
                    <div style={{ marginTop: 24, paddingTop: 24, borderTop: `1px solid ${LINE}` }}>
                      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
                        AI-аналіз документів
                      </div>

                      {!docAnalysis[t.id] && (
                        <button
                          onClick={() => analyzeDocuments(t.id)}
                          disabled={docAnalysisLoading === t.id}
                          style={{
                            background: docAnalysisLoading === t.id ? MUTED : GREEN,
                            color: "white",
                            border: "none",
                            padding: "10px 22px",
                            borderRadius: 8,
                            fontWeight: 500,
                            fontSize: 14,
                            cursor: docAnalysisLoading === t.id ? "default" : "pointer",
                          }}
                        >
                          {docAnalysisLoading === t.id ? "Аналізую документи..." : "Проаналізувати документи"}
                        </button>
                      )}

                      {docAnalysisError && (
                        <div style={{ color: "#991B1B", fontSize: 13, marginTop: 8 }}>{docAnalysisError}</div>
                      )}

                      {docAnalysis[t.id] && (
                        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                          <div>
                            <div style={{ fontSize: 12, color: MUTED, textTransform: "uppercase", marginBottom: 4 }}>
                              Кваліфікаційні вимоги
                            </div>
                            <div style={{ fontSize: 14, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                              {docAnalysis[t.id].qualification_requirements ?? "—"}
                            </div>
                          </div>
                          <div>
                            <div style={{ fontSize: 12, color: MUTED, textTransform: "uppercase", marginBottom: 4 }}>
                              Потрібні документи для подачі
                            </div>
                            <div style={{ fontSize: 14, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                              {docAnalysis[t.id].required_documents ?? "—"}
                            </div>
                          </div>
                          <div>
                            <div style={{ fontSize: 12, color: MUTED, textTransform: "uppercase", marginBottom: 4 }}>
                              Ключові дедлайни (з тексту документів)
                            </div>
                            <div style={{ fontSize: 14, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                              {docAnalysis[t.id].key_deadlines ?? "—"}
                            </div>
                          </div>
                          <div
                            style={{
                              background: "#FFFBEB",
                              border: "1px solid #FDE68A",
                              borderRadius: 8,
                              padding: "12px 16px",
                            }}
                          >
                            <div style={{ fontSize: 12, color: "#92400E", textTransform: "uppercase", marginBottom: 4, fontWeight: 600 }}>
                              ⚠️ На що звернути увагу
                            </div>
                            <div style={{ fontSize: 14, lineHeight: 1.6, color: "#78350F", whiteSpace: "pre-wrap" }}>
                              {docAnalysis[t.id].risks_notes ?? "—"}
                            </div>
                          </div>
                          {/* ROADMAP-24 (2026-10-03) */}
                          {docAnalysis[t.id].tailoring_flags && !/не виявлено/i.test(docAnalysis[t.id].tailoring_flags) && (
                            <div style={{ background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: 8, padding: "12px 16px" }}>
                              <div style={{ fontSize: 12, color: "#991B1B", textTransform: "uppercase", marginBottom: 4, fontWeight: 600 }}>
                                🎯 Можливі ознаки "заточки" під постачальника
                              </div>
                              <div style={{ fontSize: 14, lineHeight: 1.6, color: "#7F1D1D", whiteSpace: "pre-wrap" }}>
                                {docAnalysis[t.id].tailoring_flags}
                              </div>
                            </div>
                          )}
                          <div style={{ fontSize: 11, color: MUTED }}>
                            Проаналізовано документів: {docAnalysis[t.id].documents_analyzed ?? "—"} · це не заміна юридичної перевірки
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Документи тендеру */}
                  {documents[t.id] && documents[t.id].length > 0 && (
                    <div style={{ marginTop: 24, paddingTop: 24, borderTop: `1px solid ${LINE}` }}>
                      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
                        Документи тендеру
                      </div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {documents[t.id].map((d: any, i: number) => (
                          <div key={i} style={{ display: "flex", gap: 10, alignItems: "center" }}>
                            {isPreviewable(d.title ?? d.documentType) ? (
                              <button
                                onClick={() => setPreviewDoc({ url: d.url, title: d.title ?? d.documentType })}
                                style={{
                                  background: "none",
                                  border: "none",
                                  color: "#1C1B1A",
                                  fontSize: 14,
                                  cursor: "pointer",
                                  padding: 0,
                                  textAlign: "left",
                                }}
                              >
                                📄 {d.title ?? d.documentType}{" "}
                                <span style={{ color: MUTED, fontSize: 12 }}>({d.documentType})</span>
                              </button>
                            ) : (
                              <span style={{ fontSize: 14, color: MUTED }}>
                                🔒 {d.title ?? d.documentType}{" "}
                                <span style={{ fontSize: 12 }}>(файл підпису, перегляд неможливий)</span>
                              </span>
                            )}
                            <a
                              href={d.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{ color: GREEN, fontSize: 12, textDecoration: "none" }}
                            >
                              відкрити окремо ↗
                            </a>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* AI-чернетка тендерної заявки — наш диференціатор */}
                  <div style={{ marginTop: 24, paddingTop: 24, borderTop: `1px solid ${LINE}` }}>
                    <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
                      AI-чернетка заявки
                    </div>

                    {!drafts[t.id] && (
                      <button
                        onClick={() => generateDraft(t.id)}
                        disabled={draftLoading === t.id}
                        style={{
                          background: draftLoading === t.id ? MUTED : GREEN,
                          color: "white",
                          border: "none",
                          padding: "10px 22px",
                          borderRadius: 8,
                          fontWeight: 500,
                          fontSize: 14,
                          cursor: draftLoading === t.id ? "default" : "pointer",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 10,
                        }}
                      >
                        {draftLoading === t.id ? (
                          <>
                            Генерую <PulseDots color="white" />
                          </>
                        ) : (
                          "Згенерувати чернетку заявки"
                        )}
                      </button>
                    )}

                    {draftError && (
                      <div style={{ color: "#991B1B", fontSize: 13, marginTop: 8 }}>{draftError}</div>
                    )}

                    {drafts[t.id] && (
                      <div>
                        <div
                          style={{
                            background: "white",
                            border: `1px solid ${LINE}`,
                            borderRadius: 8,
                            padding: 20,
                            fontSize: 14,
                            lineHeight: 1.7,
                            maxHeight: 400,
                            overflowY: "auto",
                          }}
                        >
                          <DraftFillIn
                            text={drafts[t.id]}
                            onChange={(finalText) => setDraftFilled((prev) => ({ ...prev, [t.id]: finalText }))}
                          />
                        </div>
                        <div style={{ display: "flex", gap: 12, marginTop: 12, alignItems: "center" }}>
                          <button
                            onClick={() => navigator.clipboard.writeText(draftFilled[t.id] ?? drafts[t.id])}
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
                            ⚠️ Заповни підсвічені поля (Enter/стрілки — перехід далі) — тоді копіюй. Це чернетка для пришвидшення роботи, не готовий до подачі документ без перевірки
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {!loading && filteredCount > 0 && (
        <div className="pager-wrap">
          <div style={{ color: MUTED, fontSize: 13 }}>
            {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, filteredCount)} з {filteredCount.toLocaleString("uk-UA")}
          </div>
          <div className="pager-row" style={{ alignItems: "center" }}>
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              style={{
                ...selectStyle,
                cursor: page === 0 ? "default" : "pointer",
                opacity: page === 0 ? 0.4 : 1,
              }}
            >
              ← Назад
            </button>

            {(() => {
              const totalPages = Math.max(1, Math.ceil(filteredCount / PAGE_SIZE));
              // minWidth (не width) — на великих базах номер останньої сторінки
              // може бути 4+ цифри (напр. 4716) і не влазив у фіксовані 36px
              // (запит користувача, 2026-09-26: "остання сторінка вилазить з
              // кнопки"); padding замість квадрата дає місце під ширші числа,
              // не зачіпаючи звичайні 1-2-значні кнопки.
              const pageButtonStyle = (isActive: boolean): React.CSSProperties => ({
                minWidth: 36,
                height: 36,
                padding: "0 8px",
                boxSizing: "border-box",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                borderRadius: 8,
                border: `1px solid ${isActive ? GREEN : LINE}`,
                background: isActive ? GREEN : "white",
                color: isActive ? "white" : "#1C1B1A",
                fontSize: 13,
                fontWeight: 500,
                cursor: "pointer",
              });

              // Показуємо: перша, остання, поточна ± 2 сусідні, решта — "…"
              const pageNumbers: (number | "...")[] = [];
              for (let i = 0; i < totalPages; i++) {
                if (i === 0 || i === totalPages - 1 || Math.abs(i - page) <= 2) {
                  pageNumbers.push(i);
                } else if (pageNumbers[pageNumbers.length - 1] !== "...") {
                  pageNumbers.push("...");
                }
              }

              return pageNumbers.map((p, idx) =>
                p === "..." ? (
                  <span key={`ellipsis-${idx}`} style={{ color: MUTED, padding: "0 4px" }}>
                    …
                  </span>
                ) : (
                  <button key={p} onClick={() => setPage(p)} style={pageButtonStyle(p === page)}>
                    {p + 1}
                  </button>
                )
              );
            })()}

            <button
              onClick={() => setPage((p) => p + 1)}
              disabled={(page + 1) * PAGE_SIZE >= filteredCount}
              style={{
                ...selectStyle,
                cursor: (page + 1) * PAGE_SIZE >= filteredCount ? "default" : "pointer",
                opacity: (page + 1) * PAGE_SIZE >= filteredCount ? 0.4 : 1,
              }}
            >
              Далі →
            </button>
          </div>
        </div>
      )}

      {/* Підписка на email-алерти — перенесена в самий низ сторінки (за
          проханням користувача 2026-09-18: щоб не займала простір і не
          заважала одразу при заході), тут натомість повноцінний блок з
          поясненням переваг, а не тонкий рядок з формою. */}
      <div
        style={{
          background: GRAY_BG,
          borderRadius: 20,
          padding: "56px 48px",
          marginTop: 64,
          display: "grid",
          gridTemplateColumns: "1.1fr 1fr",
          gap: 48,
          alignItems: "center",
        }}
        className="subscribe-footer-grid"
      >
        <div>
          <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
            Email-сповіщення
          </div>
          <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: "clamp(22px, 2.8vw, 30px)", lineHeight: 1.25, marginBottom: 16 }}>
            Не шукай тендери щодня — хай вони самі приходять на пошту
          </div>
          <p style={{ color: MUTED, fontSize: 14.5, lineHeight: 1.7, marginBottom: 24, maxWidth: 480 }}>
            Один раз налаштуй фільтри вище (категорія, регіон, мінімальна сума) — і більше не пропустиш
            жоден новий тендер, що їм відповідає, навіть якщо не заходиш у сервіс щодня.
          </p>
          <div style={{ display: "grid", gap: 14 }}>
            {[
              { icon: "⚡", text: "Миттєво або раз на тиждень підсумком — обираєш ритм сам" },
              { icon: "🎯", text: "Точно під твої фільтри з цього екрана — жодного зайвого сміття" },
              { icon: "⏱️", text: "Дізнаєшся першим, поки конкуренти ще гортають список вручну" },
              { icon: "🔕", text: "Без спаму: лише нові тендери, що реально підходять під критерії" },
            ].map((b) => (
              <div key={b.text} style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                <span style={{ fontSize: 15, lineHeight: 1.5 }}>{b.icon}</span>
                <span style={{ fontSize: 13.5, color: "#1C1B1A", lineHeight: 1.5 }}>{b.text}</span>
              </div>
            ))}
          </div>
        </div>

        <div
          style={{
            background: "white",
            border: `1px solid ${LINE}`,
            borderRadius: 16,
            padding: "32px 28px",
          }}
        >
          <div style={{ fontSize: 14, fontWeight: 500, marginBottom: 18 }}>
            Підписатись за поточними фільтрами
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <input
              type="email"
              placeholder="твій email"
              value={subEmail}
              onChange={(e) => setSubEmail(e.target.value)}
              style={{ ...selectStyle, width: "100%", boxSizing: "border-box" }}
            />
            <select
              value={subFrequency}
              onChange={(e) => setSubFrequency(e.target.value as "instant" | "weekly")}
              style={{ ...selectStyle, width: "100%", boxSizing: "border-box" }}
            >
              <option value="instant">Миттєво</option>
              <option value="weekly">Раз на тиждень</option>
            </select>
            <button
              onClick={subscribe}
              disabled={subStatus === "saving"}
              style={{
                background: GREEN,
                color: "white",
                border: "none",
                padding: "12px 24px",
                borderRadius: 8,
                fontWeight: 500,
                fontSize: 14,
                cursor: "pointer",
              }}
            >
              {subStatus === "saving" ? "..." : "Підписатись"}
            </button>
            {subStatus === "done" && <span style={{ color: GREEN, fontSize: 13.5 }}>Готово, будемо надсилати!</span>}
            {subStatus === "error" && <span style={{ color: "#991B1B", fontSize: 13.5 }}>Перевір email і спробуй ще раз</span>}
          </div>
        </div>
      </div>

      {previewDoc && (
        <div
          onClick={() => setPreviewDoc(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(10,10,10,0.5)",
            backdropFilter: "blur(6px)",
            WebkitBackdropFilter: "blur(6px)",
            zIndex: 100,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 40,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "white",
              borderRadius: 12,
              width: "100%",
              maxWidth: 900,
              height: "85vh",
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                padding: "16px 24px",
                borderBottom: `1px solid ${LINE}`,
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <div style={{ fontWeight: 500, fontSize: 15 }}>{previewDoc.title}</div>
              <button
                onClick={() => setPreviewDoc(null)}
                style={{ background: "none", border: "none", fontSize: 20, cursor: "pointer", color: MUTED }}
              >
                ✕
              </button>
            </div>
            <iframe
              src={`/api/document-preview?url=${encodeURIComponent(previewDoc.url)}&title=${encodeURIComponent(previewDoc.title)}`}
              style={{ flex: 1, border: "none" }}
              title={previewDoc.title}
            />
          </div>
        </div>
      )}
    </div>
  );
}

const selectStyle: React.CSSProperties = {
  padding: "10px 14px",
  border: `1px solid ${LINE}`,
  borderRadius: 8,
  fontFamily: "'Inter', sans-serif",
  fontSize: 14,
  color: "#1C1B1A",
  background: "white",
};

// Назви категорій CPV бувають дуже довгими — без обмеження ширини <select>
// сам розтягується під найдовший <option> і вилазить за екран (на мобільному
// виглядало як суцільна лінія без правої межі поля). Значення, що не влізло,
// просто обрізається "…" — повний текст лишається в самому випадному списку.
const narrowSelectStyle: React.CSSProperties = {
  ...selectStyle,
  maxWidth: "100%",
  width: 190,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
};
