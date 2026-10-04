"use client";

/**
 * app/TenderDetailPanel.tsx
 *
 * "Мій конвеєр у ЛК" (2026-09-25, запит користувача) — панель деталей
 * тендера (стадії, аналітика замовника, переможець, нотатки, AI-аналіз
 * документів, AI-чернетка), яку картка конвеєра розгортає. Самостійна
 * копія логіки з app/(app)/dashboard/page.tsx (не рефакторинг того
 * файлу) — свідомо: дашборд уже робочий і перевірений, тримати одну
 * спільну компоненту з keyed-by-id стейтом означало б ризикувати ним
 * заради переїзду конвеєра. Тут стейт простіший — одна інстанція на
 * один тендер, не словник по id.
 */

import { useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";
import PulseDots from "./Loader";
import DigestButton from "./DigestButton";
import DraftFillIn from "./DraftFillIn";
import TenderChecklist from "./TenderChecklist";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

const PROCUREMENT_TYPE_LABELS: Record<string, string> = {
  aboveThreshold: "Відкриті торги",
  aboveThresholdEU: "Відкриті торги (ЄС)",
  aboveThresholdUA: "Відкриті торги (нац.)",
  belowThreshold: "Спрощена закупівля",
  reporting: "Звіт про пряму закупівлю",
  negotiation: "Переговорна процедура",
  "negotiation.quick": "Переговорна процедура (термінова)",
  priceQuotation: "Запит цінових пропозицій",
  closeFrameworkAgreementUA: "Рамкова угода",
};

function procurementTypeLabel(type: string | null): string | null {
  if (!type) return null;
  return PROCUREMENT_TYPE_LABELS[type] ?? type;
}

const NO_AUCTION_TYPES = ["reporting", "negotiation", "negotiation.quick"];
function hasAuction(type: string | null): boolean {
  return type ? !NO_AUCTION_TYPES.includes(type) : true;
}

function currentStageKey(status: string | null): string {
  if (!status) return "";
  if (status === "draft") return "enquiry";
  if (status === "active.enquiries") return "enquiry";
  if (status === "active.tendering" || status === "active") return "tendering";
  if (status === "active.auction") return "auction";
  if (status === "active.qualification") return "qualification";
  if (status === "active.awarded") return "award";
  return "done";
}

function formatDate(d: string | null | undefined): string | null {
  if (!d) return null;
  return new Date(d).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

const NON_PREVIEWABLE_EXT = [".p7s", ".zip", ".rar", ".7z", ".sig", ".dat"];
function isPreviewable(title: string): boolean {
  const lower = (title ?? "").toLowerCase();
  return !NON_PREVIEWABLE_EXT.some((ext) => lower.endsWith(ext));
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

export type TenderDetailPanelTender = {
  id: string;
  title: string;
  estimated_value: number | null;
  currency: string | null;
  buyer_id: string | null;
  category?: string | null;
};

export default function TenderDetailPanel({
  tender: t,
  pipelineItemId,
}: {
  tender: TenderDetailPanelTender;
  // Для кнопки "Порахувати прибуток" — калькулятор зберігає результат
  // назад саме на цей рядок конвеєра, не на голий tender.
  pipelineItemId?: string;
}) {
  const [loaded, setLoaded] = useState(false);
  const [analytics, setAnalytics] = useState<any>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [competitors, setCompetitors] = useState<any[]>([]);
  const [documents, setDocuments] = useState<any[]>([]);
  const [stages, setStages] = useState<any>(null);
  const [winner, setWinner] = useState<any>(null);
  const [notes, setNotes] = useState<any[]>([]);
  const [noteDraft, setNoteDraft] = useState<{ author: string; text: string }>({ author: "", text: "" });
  const [previewDoc, setPreviewDoc] = useState<{ url: string; title: string } | null>(null);

  const [draft, setDraft] = useState<string | null>(null);
  const [draftLoading, setDraftLoading] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [draftFilled, setDraftFilled] = useState<string | null>(null);

  const [docAnalysis, setDocAnalysis] = useState<any>(null);
  const [docAnalysisLoading, setDocAnalysisLoading] = useState(false);
  const [docAnalysisError, setDocAnalysisError] = useState<string | null>(null);

  async function loadOnce() {
    if (loaded) return;
    setLoaded(true);

    const res = await fetch(`/api/tender-live-details?tenderId=${t.id}`);
    const raw = res.ok ? await res.json() : {};
    setDocuments(raw.documents ?? []);
    setStages({
      tenderID: raw.tenderID ?? null,
      procurementMethodType: raw.procurementMethodType ?? null,
      status: raw.status ?? null,
      enquiryPeriod: raw.enquiryPeriod ?? null,
      tenderPeriod: raw.tenderPeriod ?? null,
      auctionPeriod: raw.auctionPeriod ?? null,
      qualificationPeriod: raw.qualificationPeriod ?? null,
      awardPeriod: raw.awardPeriod ?? null,
    });

    // Перевіряємо наявні чернетки/аналіз документів — щоб бейджі й секції
    // одразу показували "вже є", а не пропонували генерувати заново.
    const { data: existingDraft } = await supabase
      .from("ai_bid_drafts")
      .select("draft_content")
      .eq("tender_id", t.id)
      .order("generated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (existingDraft?.draft_content) setDraft(existingDraft.draft_content);

    if (t.buyer_id) {
      setAnalyticsLoading(true);
      const { data } = await supabase.rpc("get_buyer_analytics", { p_buyer_id: t.buyer_id });
      if (data?.[0]) setAnalytics(data[0]);
      setAnalyticsLoading(false);
    }

    // "Хто зазвичай конкурує в цій категорії" (2026-09-30) — склад
    // учасників САМЕ ЦЬОГО тендеру здебільшого прихований до етапу
    // кваліфікації/аукціону (щоб уникнути змови), тому замість "хто
    // подався сюди" показуємо "хто зазвичай бере участь у тендерах
    // такої категорії" — доступно вже на етапі рішення "чи братись".
    if (t.category) {
      const { data: compData } = await supabase.rpc("get_category_competitors", { p_category: t.category });
      if (compData) setCompetitors(compData);
    }

    const { data: winnerData } = await supabase.rpc("get_tender_winner", { p_tender_id: t.id });
    if (winnerData?.[0]) setWinner(winnerData[0]);

    const { data: notesData } = await supabase.from("tender_notes").select("*").eq("tender_id", t.id).order("created_at", { ascending: false });
    setNotes(notesData ?? []);
  }

  // useState-lazy-load-on-mount: панель монтується лише коли картку
  // розгорнуто (умовний рендер батьком), тож "on mount" тут і є "on expand".
  useState(() => {
    loadOnce();
  });

  async function addNote() {
    if (!noteDraft.author || !noteDraft.text) return;
    const { error } = await supabase.from("tender_notes").insert({ tender_id: t.id, author_name: noteDraft.author, note_text: noteDraft.text });
    if (!error) {
      const { data: notesData } = await supabase.from("tender_notes").select("*").eq("tender_id", t.id).order("created_at", { ascending: false });
      setNotes(notesData ?? []);
      setNoteDraft((prev) => ({ author: prev.author, text: "" }));
    }
  }

  async function generateDraft() {
    track("generate_draft_click", { tenderId: t.id, source: "pipeline" });
    setDraftLoading(true);
    setDraftError(null);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const res = await fetch("/api/generate-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) },
        body: JSON.stringify({ tenderId: t.id }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Помилка генерації");
      track("generate_draft_success", { tenderId: t.id, source: "pipeline" });
      setDraft(body.draft);
    } catch (err: any) {
      track("generate_draft_error", { tenderId: t.id, message: err.message });
      setDraftError(err.message);
    } finally {
      setDraftLoading(false);
    }
  }

  async function analyzeDocuments() {
    track("analyze_documents_click", { tenderId: t.id, source: "pipeline" });
    setDocAnalysisLoading(true);
    setDocAnalysisError(null);
    try {
      const res = await fetch("/api/analyze-documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tenderId: t.id }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Помилка аналізу");
      track("analyze_documents_success", { tenderId: t.id, source: "pipeline" });
      setDocAnalysis(body.analysis);
    } catch (err: any) {
      track("analyze_documents_error", { tenderId: t.id, message: err.message });
      setDocAnalysisError(err.message);
    } finally {
      setDocAnalysisLoading(false);
    }
  }

  const calculatorHref = `/calculator?bid=${t.estimated_value ?? ""}&title=${encodeURIComponent(t.title)}${
    pipelineItemId ? `&pipelineItemId=${pipelineItemId}` : ""
  }`;

  return (
    <div style={{ background: GRAY_BG, borderRadius: 12, padding: "24px 28px" }}>
      <div style={{ marginBottom: 20, display: "flex", gap: 10, flexWrap: "wrap" }}>
        {stages?.tenderID && (
          <a
            href={`https://prozorro.gov.ua/tender/${stages.tenderID}`}
            target="_blank"
            rel="noopener noreferrer"
            style={{ display: "inline-flex", alignItems: "center", gap: 6, color: GREEN, fontSize: 13, fontWeight: 500, textDecoration: "none", background: "white", border: `1px solid ${LINE}`, borderRadius: 100, padding: "6px 14px" }}
          >
            Переглянути на Prozorro ↗
          </a>
        )}
        <Link
          href={`/tenders/${t.id}`}
          style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "#1C1B1A", fontSize: 13, fontWeight: 500, textDecoration: "none", background: "white", border: `1px solid ${LINE}`, borderRadius: 100, padding: "6px 14px" }}
        >
          Повна сторінка тендера →
        </Link>
        <Link
          href={calculatorHref}
          style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "#1C1B1A", fontSize: 13, fontWeight: 500, textDecoration: "none", background: "white", border: `1px solid ${LINE}`, borderRadius: 100, padding: "6px 14px" }}
        >
          💰 Порахувати прибуток →
        </Link>
        <DigestButton entityType="tender" entityId={t.id} size="compact" />
      </div>

      {stages && (
        <div style={{ marginBottom: 28, paddingBottom: 24, borderBottom: `1px solid ${LINE}` }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16, flexWrap: "wrap", gap: 8 }}>
            <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500 }}>Стадії тендеру</div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              {procurementTypeLabel(stages.procurementMethodType) && (
                <span style={{ fontSize: 12, color: MUTED, background: "white", border: `1px solid ${LINE}`, padding: "4px 10px", borderRadius: 100 }}>
                  {procurementTypeLabel(stages.procurementMethodType)}
                </span>
              )}
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  padding: "4px 10px",
                  borderRadius: 100,
                  background: hasAuction(stages.procurementMethodType) ? "#EFF9F3" : GRAY_BG,
                  color: hasAuction(stages.procurementMethodType) ? GREEN : MUTED,
                }}
              >
                {hasAuction(stages.procurementMethodType) ? "З аукціоном" : "Без аукціону"}
              </span>
            </div>
          </div>

          {(() => {
            const stageList = [
              { key: "enquiry", label: "Запитання", period: stages.enquiryPeriod },
              { key: "tendering", label: "Заявки", period: stages.tenderPeriod },
              ...(hasAuction(stages.procurementMethodType) ? [{ key: "auction", label: "Аукціон", period: stages.auctionPeriod }] : []),
              { key: "qualification", label: "Кваліфікація", period: stages.qualificationPeriod },
              { key: "award", label: "Переможець", period: stages.awardPeriod },
            ];
            const activeKey = currentStageKey(stages.status);
            const activeIdx = stageList.findIndex((s) => s.key === activeKey);
            const hasAnyDates = stageList.some((s) => s.period?.startDate || s.period?.endDate);

            if (!hasAnyDates) {
              return (
                <div style={{ fontSize: 13, color: MUTED, background: "white", border: `1px solid ${LINE}`, borderRadius: 8, padding: "12px 16px" }}>
                  Prozorro не публікує дати стадій для цієї процедури.
                </div>
              );
            }

            return (
              <div>
                <div style={{ display: "flex", gap: 4, marginBottom: 8 }}>
                  {stageList.map((s, idx) => {
                    const isDone = activeIdx >= 0 && idx < activeIdx;
                    const isCurrent = idx === activeIdx;
                    return <div key={s.key} style={{ flex: 1, height: 8, borderRadius: 4, background: isCurrent ? GREEN : isDone ? "#9FC7AE" : LINE }} />;
                  })}
                </div>
                <div style={{ display: "flex", gap: 4 }}>
                  {stageList.map((s, idx) => {
                    const isCurrent = idx === activeIdx;
                    const start = formatDate(s.period?.startDate);
                    const end = formatDate(s.period?.endDate);
                    return (
                      <div key={s.key} style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: isCurrent ? 600 : 500, fontSize: 12, color: isCurrent ? "#1C1B1A" : MUTED, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {s.label}
                        </div>
                        <div style={{ fontSize: 10, color: MUTED, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{end ?? start ?? "—"}</div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>Аналітика замовника</div>
      {analyticsLoading ? (
        <div style={{ color: MUTED, fontSize: 14 }}>Рахую...</div>
      ) : analytics ? (
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 28, marginBottom: 28, flexWrap: "wrap" }}>
            <div
              style={{
                width: 88,
                height: 88,
                borderRadius: "50%",
                border: `4px solid ${analytics.win_score >= 60 ? GREEN : analytics.win_score >= 35 ? "#D4A017" : "#B44"}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexDirection: "column",
                flexShrink: 0,
              }}
            >
              <div style={{ fontWeight: 600, fontSize: 24 }}>{analytics.win_score}</div>
              <div style={{ fontSize: 9, color: MUTED, textTransform: "uppercase" }}>Win Score</div>
            </div>
            <div>
              <div style={{ fontSize: 12, color: MUTED, textTransform: "uppercase", marginBottom: 4 }}>Рекомендована ставка</div>
              <div style={{ fontWeight: 100, fontSize: 32 }}>
                {t.estimated_value && analytics.avg_discount_pct != null
                  ? formatMoney(t.estimated_value * (1 - analytics.avg_discount_pct / 100), t.currency)
                  : "— недостатньо даних"}
              </div>
              <div style={{ fontSize: 12, color: MUTED }}>на основі типової знижки переможців у цього замовника</div>
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 24 }}>
            <div>
              <div style={{ fontWeight: 100, fontSize: 36 }}>{analytics.total_tenders}</div>
              <div style={{ color: MUTED, fontSize: 12 }}>тендерів всього</div>
            </div>
            <div>
              <div style={{ fontWeight: 100, fontSize: 36 }}>{analytics.unique_winners}</div>
              <div style={{ color: MUTED, fontSize: 12 }}>різних переможців</div>
            </div>
            <div>
              <div style={{ fontWeight: 100, fontSize: 36 }}>{analytics.avg_bidders ?? "—"}</div>
              <div style={{ color: MUTED, fontSize: 12 }}>учасників в середньому</div>
            </div>
            <div>
              <div style={{ fontWeight: 100, fontSize: 36 }}>{analytics.avg_discount_pct != null ? `${analytics.avg_discount_pct}%` : "—"}</div>
              <div style={{ color: MUTED, fontSize: 12 }}>типова знижка переможця</div>
            </div>
          </div>
        </div>
      ) : (
        <div style={{ color: MUTED, fontSize: 14 }}>Даних недостатньо для аналітики.</div>
      )}
      {analytics && analytics.total_tenders > 1 && (
        <div style={{ marginTop: 16, fontSize: 13, color: MUTED }}>
          {analytics.unique_winners / analytics.total_tenders < 0.5
            ? '⚠️ Схоже на "закритого" замовника — невелика кількість різних переможців відносно кількості тендерів.'
            : "Замовник регулярно змінює переможців — конкуренція відкрита."}
        </div>
      )}
      {/* "Надійність замовника" v1 (2026-09-30) — % власних тендерів
          замовника, скасованих уже після подання заявок (не оплата
          договору — цих даних немає в публічному Prozorro API, перевірено
          напряму). Той самий reliability_flag, що на /buyer/[id], тут же,
          де людина реально вирішує "чи братись за цей тендер". */}
      {analytics?.reliability_flag && analytics.reliability_flag !== "reliable" && (
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            marginTop: 10,
            background: analytics.reliability_flag === "risky" ? "#FBEEEE" : "#FBF6E8",
            color: analytics.reliability_flag === "risky" ? "#B33" : "#8A6D1F",
            fontSize: 12.5,
            fontWeight: 500,
            padding: "6px 14px",
            borderRadius: 100,
          }}
        >
          <span>{analytics.reliability_flag === "risky" ? "🔴" : "🟡"}</span>
          <span>
            {analytics.reliability_flag === "risky" ? "Часто скасовує тендери" : "Підвищений ризик скасувань"}
            {analytics.cancel_pct != null && ` — ${analytics.cancel_pct}%`}
          </span>
        </div>
      )}

      {winner && (
        <div style={{ marginTop: 24, paddingTop: 24, borderTop: `1px solid ${LINE}` }}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>Як переміг переможець</div>
          <div style={{ fontWeight: 500, fontSize: 16, marginBottom: 8 }}>{winner.company_name}</div>
          <div style={{ display: "flex", gap: 32, flexWrap: "wrap" }}>
            <div>
              <div style={{ fontWeight: 100, fontSize: 24 }}>{formatMoney(winner.bid_amount, t.currency)}</div>
              <div style={{ color: MUTED, fontSize: 12 }}>переможна ставка {winner.discount_pct != null ? `(знижка ${winner.discount_pct}%)` : ""}</div>
            </div>
            <div>
              <div style={{ fontWeight: 100, fontSize: 24 }}>{winner.total_wins ?? "—"}</div>
              <div style={{ color: MUTED, fontSize: 12 }}>перемог всього в компанії</div>
            </div>
            <div>
              <div style={{ fontWeight: 100, fontSize: 24 }}>{winner.top_category ?? "—"}</div>
              <div style={{ color: MUTED, fontSize: 12 }}>їхня топ-категорія</div>
            </div>
          </div>
        </div>
      )}

      {competitors.length > 0 && (
        <div style={{ marginTop: 24, paddingTop: 24, borderTop: `1px solid ${LINE}` }}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 4 }}>
            Хто зазвичай конкурує в цій категорії
          </div>
          <div style={{ color: MUTED, fontSize: 12.5, marginBottom: 14 }}>
            Склад учасників саме цього тендеру ще прихований — це найактивніші гравці за всю історію тендерів такої категорії.
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {competitors.map((c) => (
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

      <div style={{ marginTop: 24, paddingTop: 24, borderTop: `1px solid ${LINE}` }}>
        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>Нотатки команди</div>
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

      {documents.length > 0 && (
        <div style={{ marginTop: 24, paddingTop: 24, borderTop: `1px solid ${LINE}` }}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>AI-аналіз документів</div>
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
              {/* ROADMAP-25 (2026-10-04) — інтерактивний чекліст замість
                  суцільного тексту, коли AI повернув структурований
                  масив (нові аналізи). Старі збережені аналізи без
                  checklist_items (зроблені до цього фічі) — fallback на
                  попередній текстовий вигляд, щоб нічого не зламати. */}
              {Array.isArray(docAnalysis.checklist_items) && docAnalysis.checklist_items.length > 0 ? (
                <TenderChecklist tenderId={t.id} items={docAnalysis.checklist_items} />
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
              {/* ROADMAP-24 (2026-10-03) — окремий блок від risks_notes
                  вище, щоб не губилось: конкретно про ознаки "заточки"
                  вимог під одного постачальника. Формулювання обережне
                  (статистичний сигнал, не звинувачення), той самий
                  принцип, що й CompanyRiskSignals.tsx. */}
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
        </div>
      )}

      {documents.length > 0 && (
        <div style={{ marginTop: 24, paddingTop: 24, borderTop: `1px solid ${LINE}` }}>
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

      <div style={{ marginTop: 24, paddingTop: 24, borderTop: `1px solid ${LINE}` }}>
        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>AI-чернетка заявки</div>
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
            <div style={{ background: "white", border: `1px solid ${LINE}`, borderRadius: 8, padding: 20, fontSize: 14, lineHeight: 1.7, maxHeight: 400, overflowY: "auto" }}>
              <DraftFillIn text={draft} onChange={(finalText) => setDraftFilled(finalText)} />
            </div>
            <div style={{ display: "flex", gap: 12, marginTop: 12, alignItems: "center", flexWrap: "wrap" }}>
              <button
                onClick={() => navigator.clipboard.writeText(draftFilled ?? draft)}
                style={{ background: "white", border: `1px solid ${LINE}`, padding: "8px 16px", borderRadius: 8, fontSize: 13, cursor: "pointer" }}
              >
                Скопіювати
              </button>
              <span style={{ color: MUTED, fontSize: 12 }}>⚠️ Заповни підсвічені поля (Enter/стрілки), тоді копіюй — це не готовий до подачі документ без перевірки.</span>
            </div>
          </div>
        )}
      </div>

      {previewDoc && (
        <div onClick={() => setPreviewDoc(null)} style={{ position: "fixed", inset: 0, background: "rgba(10,10,10,0.5)", backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)", zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 40 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: "white", borderRadius: 12, width: "100%", maxWidth: 900, height: "85vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <div style={{ padding: "16px 24px", borderBottom: `1px solid ${LINE}`, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ fontWeight: 500, fontSize: 15 }}>{previewDoc.title}</div>
              <button onClick={() => setPreviewDoc(null)} style={{ background: "none", border: "none", fontSize: 20, cursor: "pointer", color: MUTED }}>
                ✕
              </button>
            </div>
            <iframe src={`/api/document-preview?url=${encodeURIComponent(previewDoc.url)}&title=${encodeURIComponent(previewDoc.title)}`} style={{ flex: 1, border: "none" }} title={previewDoc.title} />
          </div>
        </div>
      )}
    </div>
  );
}
