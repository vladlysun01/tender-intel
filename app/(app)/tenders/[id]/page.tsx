"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import PulseDots from "@/app/Loader";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from "recharts";
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";
import DraftFillIn from "@/app/DraftFillIn";
import TenderChecklist from "@/app/TenderChecklist";

// Той самий перелік, що й app/TenderDetailPanel.tsx — файли підписів
// (.p7s тощо) не мають сенсу превʼювати.
const NON_PREVIEWABLE_EXT = [".p7s", ".zip", ".rar", ".7z", ".sig", ".dat"];
function isPreviewable(title: string): boolean {
  const lower = (title ?? "").toLowerCase();
  return !NON_PREVIEWABLE_EXT.some((ext) => lower.endsWith(ext));
}

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE_COLOR = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

const selectStyle: React.CSSProperties = {
  padding: "10px 14px",
  border: `1px solid ${LINE_COLOR}`,
  borderRadius: 8,
  fontFamily: "'Inter', sans-serif",
  fontSize: 14,
  color: "#1C1B1A",
  background: "white",
};

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

const STATUS_LABELS: Record<string, string> = {
  draft: "Чернетка",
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
function statusLabel(status: string | null): string {
  if (!status) return "—";
  return STATUS_LABELS[status] ?? status;
}

export default function TenderDetailPage() {
  const params = useParams();
  const tenderId = params?.id as string;

  const [tender, setTender] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [analytics, setAnalytics] = useState<any>(null);
  const [competitors, setCompetitors] = useState<any[]>([]);
  const [bids, setBids] = useState<any[]>([]);
  const [otherTenders, setOtherTenders] = useState<any[]>([]);
  const [priceTrend, setPriceTrend] = useState<any[]>([]);
  const [selectedYear, setSelectedYear] = useState<string>("all");

  const [chatMessages, setChatMessages] = useState<{ id?: string; role: string; content: string }[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [recommendedBid, setRecommendedBid] = useState<any>(null);
  const [fitScore, setFitScore] = useState<any>(null);
  const [winner, setWinner] = useState<any>(null);
  const [fitExpanded, setFitExpanded] = useState(false);
  const [docAnalysis, setDocAnalysis] = useState<any>(null);
  const [docAnalysisLoading, setDocAnalysisLoading] = useState(false);
  const [docAnalysisError, setDocAnalysisError] = useState<string | null>(null);

  // 2026-10-04 (запит користувача: "не бачу де згенерувати чернетку
  // коли відкриваю повнісю сторінку тендера") — повна сторінка тендера
  // (на відміну від бічної панелі конвеєра TenderDetailPanel.tsx) не мала
  // ЖОДНОЇ з цих фіч: чернетки, повного аналізу документів з чеклістом,
  // списку документів, нотаток. Портовано звідти тим самим self-contained
  // підходом (не спільний компонент — той самий принцип, що й
  // TenderDetailPanel.tsx, щоб не ризикувати вже робочою панеллю).
  const [draft, setDraft] = useState<string | null>(null);
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [draftFilled, setDraftFilled] = useState<string | null>(null);

  const [documents, setDocuments] = useState<any[]>([]);
  const [previewDoc, setPreviewDoc] = useState<{ url: string; title: string } | null>(null);

  const [notes, setNotes] = useState<any[]>([]);
  const [noteDraft, setNoteDraft] = useState<{ author: string; text: string }>({ author: "", text: "" });

  useEffect(() => {
    if (tenderId) loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenderId]);

  async function loadAll() {
    setLoading(true);

    const { data: tenderData } = await supabase
      .from("tenders")
      .select(
        "id, title, category, cpv_code, estimated_value, currency, status, date_published, deadline, buyer_id, tender_number, buyers(id, name, region, edrpou)"
      )
      .eq("id", tenderId)
      .single();

    setTender(tenderData);

    supabase
      .from("tender_chat_messages")
      .select("id, role, content")
      .eq("tender_id", tenderId)
      .order("created_at", { ascending: true })
      .then(({ data }) => setChatMessages(data ?? []));

    if (tenderData?.buyer_id) {
      const { data: analyticsData } = await supabase.rpc("get_buyer_analytics", {
        p_buyer_id: tenderData.buyer_id,
        p_category: tenderData.category,
      });
      if (analyticsData && analyticsData[0]) setAnalytics(analyticsData[0]);

      const { data: others } = await supabase
        .from("tenders")
        .select("id, title, status, date_published, estimated_value, currency")
        .eq("buyer_id", tenderData.buyer_id)
        .neq("id", tenderId)
        .order("date_published", { ascending: false, nullsFirst: false })
        .limit(15);
      setOtherTenders(others ?? []);
    }

    const { data: bidsData } = await supabase.rpc("get_tender_bids_full", { p_tender_id: tenderId });
    setBids(bidsData ?? []);

    const { data: recommendedData } = await supabase.rpc("get_recommended_bid", { p_tender_id: tenderId });
    if (recommendedData && recommendedData[0]) setRecommendedBid(recommendedData[0]);

    const { data: fitData } = await supabase.rpc("get_fit_score", { p_tender_id: tenderId });
    if (fitData && fitData[0]) setFitScore(fitData[0]);

    const { data: winnerData } = await supabase.rpc("get_tender_winner", { p_tender_id: tenderId });
    if (winnerData && winnerData[0]) setWinner(winnerData[0]);

    // "*" — не лише risks_notes/tailoring_flags для компактного зведення у
    // fitScore, а повний рядок: потрібен і для нової картки AI-аналізу
    // документів з чеклістом нижче (qualification_requirements/
    // checklist_items/key_deadlines/documents_analyzed).
    const { data: analysisData } = await supabase
      .from("tender_document_analysis")
      .select("*")
      .eq("tender_id", tenderId)
      .maybeSingle();
    setDocAnalysis(analysisData);

    // Жива деталізація з Prozorro (документи) — той самий ендпоінт, що й
    // TenderDetailPanel.tsx.
    fetch(`/api/tender-live-details?tenderId=${tenderId}`)
      .then((res) => (res.ok ? res.json() : {}))
      .then((raw: any) => setDocuments(raw.documents ?? []))
      .catch(() => {});

    const { data: existingDraft } = await supabase
      .from("ai_bid_drafts")
      .select("draft_content")
      .eq("tender_id", tenderId)
      .order("generated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (existingDraft?.draft_content) setDraft(existingDraft.draft_content);

    const { data: notesData } = await supabase.from("tender_notes").select("*").eq("tender_id", tenderId).order("created_at", { ascending: false });
    setNotes(notesData ?? []);

    if (tenderData?.category) {
      const { data: trendData } = await supabase.rpc("get_category_price_trend", {
        p_category: tenderData.category,
      });
      setPriceTrend(trendData ?? []);

      // "Хто зазвичай конкурує в цій категорії" (2026-09-30) — лише як
      // запасний варіант для СЕ бачення в bids.length === 0 нижче: коли
      // реальний список учасників цього тендеру ще прихований (активний
      // тендер), показуємо типових гравців категорії замість порожнечі.
      const { data: compData } = await supabase.rpc("get_category_competitors", {
        p_category: tenderData.category,
      });
      setCompetitors(compData ?? []);
    }

    setLoading(false);
  }

  async function sendChatMessage() {
    const text = chatInput.trim();
    if (!text || chatLoading) return;

    setChatError(null);
    setChatLoading(true);
    setChatInput("");
    setChatMessages((prev) => [...prev, { role: "user", content: text }]);

    try {
      const res = await fetch("/api/tender-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenderId, message: text }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Помилка чату");
      setChatMessages((prev) => [...prev, { role: "assistant", content: body.reply }]);
    } catch (err: any) {
      setChatError(err.message);
      // повертаємо питання в поле вводу, щоб не втратити його
      setChatInput(text);
      setChatMessages((prev) => prev.slice(0, -1));
    } finally {
      setChatLoading(false);
    }
  }

  async function generateDraft() {
    track("generate_draft_click", { tenderId, source: "full_page" });
    setDraftLoading(true);
    setDraftError(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const res = await fetch("/api/generate-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ tenderId }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Помилка генерації");
      track("generate_draft_success", { tenderId, source: "full_page" });
      setDraft(body.draft);
    } catch (err: any) {
      track("generate_draft_error", { tenderId, message: err.message });
      setDraftError(err.message);
    } finally {
      setDraftLoading(false);
    }
  }

  async function analyzeDocuments() {
    track("analyze_documents_click", { tenderId, source: "full_page" });
    setDocAnalysisLoading(true);
    setDocAnalysisError(null);
    try {
      const res = await fetch("/api/analyze-documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenderId }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Помилка аналізу");
      track("analyze_documents_success", { tenderId, source: "full_page" });
      setDocAnalysis(body.analysis);
    } catch (err: any) {
      track("analyze_documents_error", { tenderId, message: err.message });
      setDocAnalysisError(err.message);
    } finally {
      setDocAnalysisLoading(false);
    }
  }

  async function addNote() {
    if (!noteDraft.author || !noteDraft.text) return;
    const { error } = await supabase.from("tender_notes").insert({ tender_id: tenderId, author_name: noteDraft.author, note_text: noteDraft.text });
    if (!error) {
      const { data: notesData } = await supabase.from("tender_notes").select("*").eq("tender_id", tenderId).order("created_at", { ascending: false });
      setNotes(notesData ?? []);
      setNoteDraft((prev) => ({ author: prev.author, text: "" }));
    }
  }

  if (loading) {
    return (
      <div className="page-pad" style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px", color: MUTED }}>
        Завантаження...
      </div>
    );
  }

  if (!tender) {
    return (
      <div className="page-pad" style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px", color: MUTED }}>
        Тендер не знайдено.
      </div>
    );
  }

  const tenderProzorroUrl = tender.tender_number
    ? `https://prozorro.gov.ua/tender/${tender.tender_number}`
    : null;
  const buyer: any = tender.buyers;
  const buyerProzorroUrl = buyer?.edrpou ? `https://prozorro.gov.ua/tender/search?edrpou=${buyer.edrpou}` : null;

  const years = Array.from(
    new Set(priceTrend.map((p: any) => String(p.month).slice(0, 4)))
  ).sort((a, b) => Number(b) - Number(a));
  const filteredTrend =
    selectedYear === "all" ? priceTrend : priceTrend.filter((p: any) => String(p.month).startsWith(selectedYear));
  const chartData = filteredTrend.map((p: any) => ({
    label: String(p.month).slice(0, 7),
    avg_value: p.avg_value,
    tender_count: p.tender_count,
  }));

  return (
    <div className="page-pad" style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px" }}>
      <Link href="/dashboard" style={{ color: GREEN, fontSize: 13, textDecoration: "none" }}>
        ← Назад до тендерів
      </Link>

      <div style={{ marginTop: 20, marginBottom: 32 }}>
        <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
          TenderIntel · повна картка тендеру
        </div>
        <h1 style={{ fontSize: 28, fontWeight: 500, marginBottom: 12, lineHeight: 1.3 }}>{tender.title}</h1>
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", color: MUTED, fontSize: 14 }}>
          <span>{buyer?.name ?? "Невідомий замовник"} · {buyer?.region ?? "—"}</span>
          {tender.cpv_code && <span>· CPV {tender.cpv_code}</span>}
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
            {statusLabel(tender.status)}
          </span>
          {fitScore && (
            <span
              onClick={() => setFitExpanded((v) => !v)}
              style={{
                fontSize: 12,
                padding: "4px 10px",
                borderRadius: 100,
                background: fitScore.fit_score >= 65 ? "#E7F3EC" : fitScore.fit_score >= 35 ? "#FBF1DA" : "#FBE9E9",
                color: fitScore.fit_score >= 65 ? GREEN : fitScore.fit_score >= 35 ? "#B8860B" : "#B44",
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              🎯 {fitScore.label} · {fitScore.fit_score}/100 {fitExpanded ? "▲" : "▼"}
            </span>
          )}
        </div>

        {fitExpanded && fitScore && (
          <div style={{ marginTop: 12, background: GRAY_BG, borderRadius: 10, padding: "16px 18px", fontSize: 13, color: MUTED, maxWidth: 480 }}>
            <div style={{ marginBottom: 6 }}>
              Відкритість замовника: <b style={{ color: "#1C1B1A" }}>{fitScore.buyer_component}/100</b> (60% ваги оцінки)
            </div>
            <div style={{ marginBottom: 6 }}>
              Конкуренція в категорії: <b style={{ color: "#1C1B1A" }}>{fitScore.competition_component}/100</b>{" "}
              (в середньому {fitScore.avg_bidders ?? "—"} учасників, 40% ваги)
            </div>
            <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${LINE_COLOR}` }}>
              {docAnalysis?.risks_notes
                ? <>⚠️ З аналізу документів: {docAnalysis.risks_notes}</>
                : "Аналіз документів тендеру ще не проводився — ризики з тексту документації тут не враховані."}
            </div>
            {/* ROADMAP-24 — окремо від risks_notes вище, не змішуємо. */}
            {docAnalysis?.tailoring_flags && !/не виявлено/i.test(docAnalysis.tailoring_flags) && (
              <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${LINE_COLOR}`, color: "#991B1B" }}>
                🎯 Можливі ознаки заточки: {docAnalysis.tailoring_flags}
              </div>
            )}
          </div>
        )}

        {/* Показуємо завжди, коли є переможець — не ховаємо за розгорткою Fit Score,
            бо "хто переміг" цінна інформація сама по собі */}
        {winner && (
          <div style={{ marginTop: 12, fontSize: 13.5, color: MUTED, maxWidth: 640 }}>
            🏆 Переміг{" "}
            <Link href={`/companies/${winner.company_id}`} style={{ color: GREEN, fontWeight: 500 }}>
              {winner.company_name}
            </Link>
            {winner.discount_pct != null && <> зі знижкою {winner.discount_pct}% від кошторису</>} ·{" "}
            {winner.total_wins} перемог всього
            {winner.top_category && <>, найчастіше в категорії "{winner.top_category}"</>}
            {winner.avg_discount_pct != null && <>, типова знижка {winner.avg_discount_pct}%</>}.
          </div>
        )}

        <div style={{ marginTop: 16, fontWeight: 100, fontSize: 40 }}>
          {formatMoney(tender.estimated_value, tender.currency)}
        </div>

        <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
          {tenderProzorroUrl && (
            <a
              href={tenderProzorroUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{ ...selectStyle, textDecoration: "none", color: GREEN, fontWeight: 500 }}
            >
              Переглянути на Prozorro ↗
            </a>
          )}
          {buyerProzorroUrl && (
            <a
              href={buyerProzorroUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{ ...selectStyle, textDecoration: "none", color: "#1C1B1A" }}
            >
              Усі тендери цього замовника на Prozorro ↗
            </a>
          )}
        </div>
      </div>

      {/* Рекомендована ціна заявки */}
      {recommendedBid && recommendedBid.scope !== "insufficient_data" && (
        <div style={{ background: GRAY_BG, borderRadius: 12, padding: "24px 28px", marginBottom: 32 }}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
            💰 Рекомендована ціна заявки
          </div>
          <div style={{ display: "flex", alignItems: "baseline", gap: 16, flexWrap: "wrap", marginBottom: 8 }}>
            <div style={{ fontWeight: 100, fontSize: 32 }}>
              {formatMoney(recommendedBid.suggested_price, tender.currency)}
            </div>
            <div style={{ color: MUTED, fontSize: 13 }}>
              ≈ знижка {recommendedBid.suggested_discount_pct}% від очікуваної вартості
            </div>
          </div>
          <div style={{ color: MUTED, fontSize: 12.5, lineHeight: 1.6, marginBottom: 14 }}>
            Орієнтир на основі {recommendedBid.sample_size} переможців{" "}
            {recommendedBid.scope === "buyer_category"
              ? "у цього замовника в цій категорії"
              : "у цій категорії загалом"}{" "}
            (типова знижка {recommendedBid.avg_discount_pct}%, скориговано на конкуренцію — в середньому{" "}
            {recommendedBid.avg_bidders} учасників). Це евристика на реальній історії, не гарантія перемоги — ціну й строки все одно потрібно перевірити самостійно.
          </div>
          <Link
            href={`/calculator?bid=${Math.round(recommendedBid.suggested_price)}&title=${encodeURIComponent(tender.title)}`}
            style={{
              display: "inline-block",
              padding: "8px 16px",
              border: `1px solid ${GREEN}`,
              borderRadius: 100,
              color: GREEN,
              fontSize: 13,
              fontWeight: 500,
              textDecoration: "none",
            }}
          >
            🧮 Порахувати реальний прибуток за цією ціною
          </Link>
        </div>
      )}

      {/* AI-чернетка заявки (2026-10-04 — раніше була лише в бічній
          панелі конвеєра, не на цій повній сторінці). */}
      <div style={{ background: GRAY_BG, borderRadius: 12, padding: "24px 28px", marginBottom: 32 }}>
        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
          AI-чернетка заявки
        </div>
        {!draft && (
          <button
            onClick={generateDraft}
            disabled={draftLoading}
            style={{ background: draftLoading ? MUTED : GREEN, color: "white", border: "none", padding: "10px 22px", borderRadius: 8, fontWeight: 500, fontSize: 14, cursor: draftLoading ? "default" : "pointer", display: "inline-flex", alignItems: "center", gap: 10 }}
          >
            {draftLoading ? (
              <>
                Генерую <PulseDots color="white" />
              </>
            ) : (
              "Згенерувати чернетку заявки"
            )}
          </button>
        )}
        {draftError && <div style={{ color: "#991B1B", fontSize: 13, marginTop: 8 }}>{draftError}</div>}
        {draft && (
          <div>
            <div style={{ background: "white", border: `1px solid ${LINE_COLOR}`, borderRadius: 8, padding: 20, fontSize: 14, lineHeight: 1.7, maxHeight: 400, overflowY: "auto" }}>
              <DraftFillIn text={draft} onChange={(finalText) => setDraftFilled(finalText)} />
            </div>
            <div style={{ display: "flex", gap: 12, marginTop: 12, alignItems: "center", flexWrap: "wrap" }}>
              <button
                onClick={() => navigator.clipboard.writeText(draftFilled ?? draft)}
                style={{ background: "white", border: `1px solid ${LINE_COLOR}`, padding: "8px 16px", borderRadius: 8, fontSize: 13, cursor: "pointer" }}
              >
                Скопіювати
              </button>
              <span style={{ color: MUTED, fontSize: 12 }}>⚠️ Заповни підсвічені поля (Enter/стрілки), тоді копіюй — це не готовий до подачі документ без перевірки.</span>
            </div>
          </div>
        )}
      </div>

      {/* AI-аналіз документів, з інтерактивним чеклістом (ROADMAP-25) —
          раніше на цій сторінці був лише компактний risks_notes/
          tailoring_flags всередині розгортки Fit Score, без можливості
          самостійно запустити аналіз чи побачити кваліфікаційні вимоги/
          дедлайни/чекліст. */}
      {documents.length > 0 && (
        <div style={{ background: GRAY_BG, borderRadius: 12, padding: "24px 28px", marginBottom: 32 }}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
            AI-аналіз документів
          </div>
          {!docAnalysis && (
            <button
              onClick={analyzeDocuments}
              disabled={docAnalysisLoading}
              style={{ background: docAnalysisLoading ? MUTED : GREEN, color: "white", border: "none", padding: "10px 22px", borderRadius: 8, fontWeight: 500, fontSize: 14, cursor: docAnalysisLoading ? "default" : "pointer" }}
            >
              {docAnalysisLoading ? "Аналізую документи..." : "Проаналізувати документи"}
            </button>
          )}
          {docAnalysisError && <div style={{ color: "#991B1B", fontSize: 13, marginTop: 8 }}>{docAnalysisError}</div>}
          {docAnalysis && (
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <div>
                <div style={{ fontSize: 12, color: MUTED, textTransform: "uppercase", marginBottom: 4 }}>Кваліфікаційні вимоги</div>
                <div style={{ fontSize: 14, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{docAnalysis.qualification_requirements ?? "—"}</div>
              </div>
              {Array.isArray(docAnalysis.checklist_items) && docAnalysis.checklist_items.length > 0 ? (
                <TenderChecklist tenderId={tenderId} items={docAnalysis.checklist_items} />
              ) : (
                <div>
                  <div style={{ fontSize: 12, color: MUTED, textTransform: "uppercase", marginBottom: 4 }}>Потрібні документи для подачі</div>
                  <div style={{ fontSize: 14, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{docAnalysis.required_documents ?? "—"}</div>
                </div>
              )}
              <div>
                <div style={{ fontSize: 12, color: MUTED, textTransform: "uppercase", marginBottom: 4 }}>Ключові дедлайни (з тексту документів)</div>
                <div style={{ fontSize: 14, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{docAnalysis.key_deadlines ?? "—"}</div>
              </div>
              <div style={{ background: "#FFFBEB", border: "1px solid #FDE68A", borderRadius: 8, padding: "12px 16px" }}>
                <div style={{ fontSize: 12, color: "#92400E", textTransform: "uppercase", marginBottom: 4, fontWeight: 600 }}>⚠️ На що звернути увагу</div>
                <div style={{ fontSize: 14, lineHeight: 1.6, color: "#78350F", whiteSpace: "pre-wrap" }}>{docAnalysis.risks_notes ?? "—"}</div>
              </div>
              {docAnalysis.tailoring_flags && !/не виявлено/i.test(docAnalysis.tailoring_flags) && (
                <div style={{ background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: 8, padding: "12px 16px" }}>
                  <div style={{ fontSize: 12, color: "#991B1B", textTransform: "uppercase", marginBottom: 4, fontWeight: 600 }}>
                    🎯 Можливі ознаки "заточки" під постачальника
                  </div>
                  <div style={{ fontSize: 14, lineHeight: 1.6, color: "#7F1D1D", whiteSpace: "pre-wrap" }}>{docAnalysis.tailoring_flags}</div>
                  <div style={{ fontSize: 11, color: "#991B1B", marginTop: 6 }}>
                    Статистичний сигнал для власної перевірки, не висновок про порушення.
                  </div>
                </div>
              )}
              <div style={{ fontSize: 11, color: MUTED }}>Проаналізовано документів: {docAnalysis.documents_analyzed ?? "—"} · це не заміна юридичної перевірки</div>
            </div>
          )}

          {documents.length > 0 && (
            <div style={{ marginTop: 24, paddingTop: 24, borderTop: `1px solid ${LINE_COLOR}` }}>
              <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>Документи тендеру</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {documents.map((d: any, i: number) => (
                  <div key={i} style={{ display: "flex", gap: 10, alignItems: "center" }}>
                    {isPreviewable(d.title ?? d.documentType) ? (
                      <button
                        onClick={() => setPreviewDoc({ url: d.url, title: d.title ?? d.documentType })}
                        style={{ background: "none", border: "none", color: "#1C1B1A", fontSize: 14, cursor: "pointer", padding: 0, textAlign: "left" }}
                      >
                        📄 {d.title ?? d.documentType} <span style={{ color: MUTED, fontSize: 12 }}>({d.documentType})</span>
                      </button>
                    ) : (
                      <span style={{ fontSize: 14, color: MUTED }}>
                        🔒 {d.title ?? d.documentType} <span style={{ fontSize: 12 }}>(файл підпису, перегляд неможливий)</span>
                      </span>
                    )}
                    <a href={d.url} target="_blank" rel="noopener noreferrer" style={{ color: GREEN, fontSize: 12, textDecoration: "none" }}>
                      відкрити окремо ↗
                    </a>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {previewDoc && (
        <div
          onClick={() => setPreviewDoc(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(10,10,10,0.5)", backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 40 }}
        >
          <div onClick={(e) => e.stopPropagation()} style={{ background: "white", borderRadius: 12, width: "100%", maxWidth: 900, height: "85vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <div style={{ padding: "16px 24px", borderBottom: `1px solid ${LINE_COLOR}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ fontWeight: 500, fontSize: 15 }}>{previewDoc.title}</div>
              <button onClick={() => setPreviewDoc(null)} style={{ background: "none", border: "none", fontSize: 20, cursor: "pointer", color: MUTED }}>
                ✕
              </button>
            </div>
            <iframe src={`/api/document-preview?url=${encodeURIComponent(previewDoc.url)}&title=${encodeURIComponent(previewDoc.title)}`} style={{ flex: 1, border: "none" }} title={previewDoc.title} />
          </div>
        </div>
      )}

      {/* Чат "Запитай AI про тендер" */}
      <div style={{ background: GRAY_BG, borderRadius: 12, padding: "24px 28px", marginBottom: 32 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500 }}>
            💬 Запитай AI про тендер
          </div>
          {/* ROADMAP-14 — той самий чат, але в Telegram: deep-link несе
              tenderId у /start payload, бот запам'ятовує контекст і далі
              звичайний текст трактує як питання (app/api/telegram-webhook). */}
          <a
            href={`https://t.me/tender_intel_newsBot?start=ask_${tenderId}`}
            target="_blank"
            rel="noreferrer"
            style={{ fontSize: 12.5, color: MUTED, textDecoration: "none", whiteSpace: "nowrap" }}
          >
            🤖 Запитати в Telegram
          </a>
        </div>

        {chatMessages.length === 0 && (
          <div style={{ color: MUTED, fontSize: 13.5, marginBottom: 14 }}>
            Наприклад: «Які умови оплати?», «Який строк поставки?», «Що потрібно подати разом із заявкою?»
          </div>
        )}

        {chatMessages.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 16 }}>
            {chatMessages.map((m, i) => (
              <div
                key={m.id ?? i}
                style={{
                  alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                  maxWidth: "80%",
                  background: m.role === "user" ? GREEN : "white",
                  color: m.role === "user" ? "white" : "#1C1B1A",
                  borderRadius: 12,
                  padding: "10px 14px",
                  fontSize: 13.5,
                  lineHeight: 1.5,
                  whiteSpace: "pre-wrap",
                }}
              >
                {m.content}
              </div>
            ))}
            {chatLoading && (
              <div style={{ color: MUTED, fontSize: 13, alignSelf: "flex-start", display: "flex", alignItems: "center", gap: 8 }}>
                AI друкує <PulseDots color={MUTED} />
              </div>
            )}
          </div>
        )}

        {chatError && <div style={{ color: "#B44", fontSize: 13, marginBottom: 10 }}>{chatError}</div>}

        <div style={{ display: "flex", gap: 10 }}>
          <input
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendChatMessage();
              }
            }}
            placeholder="Постав питання про цей тендер..."
            style={{ ...selectStyle, flex: 1 }}
            disabled={chatLoading}
          />
          <button
            onClick={sendChatMessage}
            disabled={chatLoading || !chatInput.trim()}
            style={{
              ...selectStyle,
              background: GREEN,
              color: "white",
              fontWeight: 500,
              border: "none",
              cursor: chatLoading || !chatInput.trim() ? "default" : "pointer",
              opacity: chatLoading || !chatInput.trim() ? 0.6 : 1,
            }}
          >
            Надіслати
          </button>
        </div>
      </div>

      {/* Аналітика замовника */}
      {analytics && (
        <div style={{ background: GRAY_BG, borderRadius: 12, padding: "24px 28px", marginBottom: 32 }}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
            Аналітика замовника
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 28, marginBottom: 24 }}>
            <div
              style={{
                width: 76,
                height: 76,
                borderRadius: "50%",
                border: `4px solid ${analytics.win_score >= 60 ? GREEN : analytics.win_score >= 35 ? "#D4A017" : "#B44"}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexDirection: "column",
                flexShrink: 0,
              }}
            >
              <div style={{ fontWeight: 600, fontSize: 22 }}>{analytics.win_score}</div>
              <div style={{ fontSize: 9, color: MUTED, textTransform: "uppercase" }}>Win Score</div>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 24, flex: 1 }}>
              <div>
                <div style={{ fontWeight: 100, fontSize: 28 }}>{analytics.total_tenders}</div>
                <div style={{ color: MUTED, fontSize: 12 }}>тендерів всього</div>
              </div>
              <div>
                <div style={{ fontWeight: 100, fontSize: 28 }}>{analytics.unique_winners}</div>
                <div style={{ color: MUTED, fontSize: 12 }}>різних переможців</div>
              </div>
              <div>
                <div style={{ fontWeight: 100, fontSize: 28 }}>{analytics.avg_bidders ?? "—"}</div>
                <div style={{ color: MUTED, fontSize: 12 }}>учасників в середньому</div>
              </div>
              <div>
                <div style={{ fontWeight: 100, fontSize: 28 }}>
                  {analytics.avg_discount_pct != null ? `${analytics.avg_discount_pct}%` : "—"}
                </div>
                <div style={{ color: MUTED, fontSize: 12 }}>типова знижка переможця</div>
              </div>
            </div>
          </div>

          {/* "Надійність замовника" (2026-09-30) — той самий
              reliability_flag, що на /buyer/[id]. */}
          {analytics.reliability_flag && analytics.reliability_flag !== "reliable" && (
            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                marginBottom: 20,
                background: analytics.reliability_flag === "risky" ? "#FBEEEE" : "#FBF6E8",
                color: analytics.reliability_flag === "risky" ? "#B33" : "#8A6D1F",
                fontSize: 13,
                fontWeight: 500,
                padding: "7px 16px",
                borderRadius: 100,
              }}
            >
              <span>{analytics.reliability_flag === "risky" ? "🔴" : "🟡"}</span>
              <span>
                {analytics.reliability_flag === "risky" ? "Часто скасовує тендери" : "Підвищений ризик скасувань"}
                {analytics.cancel_pct != null && ` — скасовано ${analytics.cancel_pct}% тендерів`}
              </span>
            </div>
          )}

          {/* Інші тендери цього замовника — клікабельно */}
          {otherTenders.length > 0 && (
            <div>
              <div style={{ fontSize: 13, color: MUTED, marginBottom: 10 }}>Інші тендери цього замовника:</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {otherTenders.map((t: any) => (
                  <Link
                    key={t.id}
                    href={`/tenders/${t.id}`}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 12,
                      padding: "10px 14px",
                      background: "white",
                      borderRadius: 8,
                      textDecoration: "none",
                      color: "#1C1B1A",
                      fontSize: 13,
                    }}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.title}</span>
                    <span style={{ color: MUTED, flexShrink: 0 }}>{formatMoney(t.estimated_value, t.currency)}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Повний список учасників/переможців */}
      <div style={{ marginBottom: 32 }}>
        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
          Учасники тендеру {bids.length > 0 ? `(${bids.length})` : ""}
        </div>
        {bids.length === 0 ? (
          competitors.length > 0 ? (
            <div>
              <div style={{ color: MUTED, fontSize: 13.5, marginBottom: 14 }}>
                Склад учасників саме цього тендеру ще прихований (зазвичай — до кваліфікації чи аукціону). Ось найактивніші гравці за всю історію тендерів такої категорії:
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {competitors.map((c: any) => (
                  <div key={c.company_id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, fontSize: 13.5, padding: "8px 0", borderBottom: `1px solid ${LINE_COLOR}` }}>
                    <span>{c.company_name}</span>
                    <span style={{ color: MUTED, whiteSpace: "nowrap" }}>
                      {c.total_wins}/{c.total_bids} перемог ({c.win_rate}%)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div style={{ color: MUTED, fontSize: 14 }}>Даних про заявки учасників немає.</div>
          )
        ) : (
          <div style={{ display: "flex", flexDirection: "column" }}>
            {bids.map((b: any) => (
              <div
                key={b.company_id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 16,
                  padding: "16px 0",
                  borderBottom: `1px solid ${LINE_COLOR}`,
                }}
              >
                <div>
                  <div style={{ fontWeight: 500, fontSize: 15, display: "flex", alignItems: "center", gap: 8 }}>
                    {b.is_winner && <span style={{ color: "#D4A017" }}>🏆</span>}
                    {b.company_name}
                  </div>
                  <div style={{ color: MUTED, fontSize: 13, display: "flex", gap: 10, alignItems: "center" }}>
                    <span>ЄДРПОУ {b.edrpou} · {b.region ?? "—"} · {b.total_wins ?? 0} перемог всього</span>
                    <a
                      href={`https://opendatabot.ua/c/${b.edrpou}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: GREEN, textDecoration: "none" }}
                    >
                      контакти ↗
                    </a>
                  </div>
                </div>
                <div style={{ fontWeight: 500, fontSize: 15, flexShrink: 0 }}>
                  {formatMoney(b.bid_amount, tender.currency)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Графік динаміки цін по категорії */}
      {tender.category && (
        <div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: 16,
              flexWrap: "wrap",
              gap: 10,
            }}
          >
            <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500 }}>
              Динаміка цін · {tender.category}
            </div>
            {years.length > 1 && (
              <select value={selectedYear} onChange={(e) => setSelectedYear(e.target.value)} style={selectStyle}>
                <option value="all">Усі роки</option>
                {years.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            )}
          </div>

          {chartData.length < 2 ? (
            <div style={{ color: MUTED, fontSize: 14 }}>
              Замало даних по цій категорії для графіка (потрібно 2+ місяці з тендерами).
            </div>
          ) : (
            <div style={{ height: 300 }}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData}>
                  <CartesianGrid stroke={LINE_COLOR} vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 12, fill: MUTED }} />
                  <YAxis tick={{ fontSize: 12, fill: MUTED }} />
                  <Tooltip
                    formatter={(value: any) => formatMoney(value, tender.currency)}
                    labelStyle={{ color: "#1C1B1A" }}
                  />
                  <Line type="monotone" dataKey="avg_value" stroke={GREEN} strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}

      {/* Нотатки команди (2026-10-04 — портовано з бічної панелі конвеєра). */}
      <div style={{ marginTop: 32 }}>
        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
          Нотатки команди
        </div>
        {notes.map((n) => (
          <div key={n.id} style={{ marginBottom: 10, fontSize: 14 }}>
            <span style={{ fontWeight: 500 }}>{n.author_name}:</span> <span style={{ color: "#1C1B1A" }}>{n.note_text}</span>
          </div>
        ))}
        <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
          <input
            placeholder="Твоє імʼя"
            value={noteDraft.author}
            onChange={(e) => setNoteDraft((prev) => ({ author: e.target.value, text: prev.text }))}
            style={{ ...selectStyle, width: 140 }}
          />
          <input
            placeholder="Нотатка..."
            value={noteDraft.text}
            onChange={(e) => setNoteDraft((prev) => ({ author: prev.author, text: e.target.value }))}
            style={{ ...selectStyle, flex: 1, minWidth: 160 }}
          />
          <button onClick={addNote} style={{ background: GREEN, color: "white", border: "none", padding: "10px 18px", borderRadius: 8, fontSize: 13, cursor: "pointer" }}>
            Додати
          </button>
        </div>
      </div>
    </div>
  );
}
