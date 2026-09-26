"use client";

/**
 * app/SaleLotDetailPanel.tsx
 *
 * "Мій конвеєр лотів у ЛК" (2026-09-25, запит користувача — те саме, що
 * тендерний конвеєр раніше) — панель деталей лота (учасники торгу,
 * повторний виставок, AI-аналіз документів, AI-чат про лот, фото),
 * яку картка конвеєра розгортає. Самостійна копія логіки з
 * app/(app)/sales/[id]/SaleLotDetail.tsx (не рефакторинг того файлу) —
 * той самий свідомий компроміс, що й TenderDetailPanel: сторінка лота
 * вже робоча й перевірена, окрема копія прибирає ризик регресії.
 * Опущено те, що дублює саму картку конвеєра (заголовок, статус,
 * кнопка "додати в конвеєр" — тут вона вже в конвеєрі за визначенням)
 * і "Назад до карти" (немає сенсу в модалці).
 */

import { useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";
import DigestButton from "./DigestButton";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

type Bid = { bidder_name: string | null; bidder_edrpou: string | null; bid_amount: number | null; is_winner: boolean };
type PrevLot = { id: string; title: string; value_amount: number | null; currency: string | null; status: string | null };
type Photo = { url: string; title: string };

const STATUS_LABELS: Record<string, string> = {
  active: "Активний",
  "active.tendering": "Приймаються заявки",
  "active.auction": "Аукціон",
  complete: "Завершено",
  cancelled: "Скасовано",
  unsuccessful: "Не відбувся",
};

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

function formatDate(d: string | null) {
  if (!d) return "—";
  return new Date(d).toLocaleString("uk-UA", { day: "2-digit", month: "long", year: "numeric" });
}

export type SaleLotDetailPanelLot = {
  id: string;
  title: string;
  description: string | null;
  value_amount: number | null;
  currency: string | null;
  selling_method: string | null;
  seller_edrpou: string | null;
  seller_name: string | null;
  region: string | null;
  locality: string | null;
  street_address: string | null;
  cadastral_number: string | null;
  tender_period_end: string | null;
  auction_start: string | null;
  auction_id: string | null;
  lot_group_id: string | null;
};

export default function SaleLotDetailPanel({
  lot: l,
  pipelineItemId,
}: {
  lot: SaleLotDetailPanelLot;
  // Для кнопки "Порахувати ROI" — калькулятор зберігає результат назад
  // саме на цей рядок конвеєра (saved_lots), не на голий лот.
  pipelineItemId?: string;
}) {
  const [loaded, setLoaded] = useState(false);
  const [bids, setBids] = useState<Bid[]>([]);
  const [prevLot, setPrevLot] = useState<PrevLot | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const [chatMessages, setChatMessages] = useState<{ id?: string; role: string; content: string }[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<any>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  // Нотатки команди — той самий підхід, що в TenderDetailPanel.tsx
  // (tender_notes), просто для лотів продажів (sale_lot_notes, нова
  // таблиця, 2026-09-26 — раніше цього для продажів не було взагалі).
  const [notes, setNotes] = useState<any[]>([]);
  const [noteDraft, setNoteDraft] = useState<{ author: string; text: string }>({ author: "", text: "" });

  async function loadOnce() {
    if (loaded) return;
    setLoaded(true);

    const { data: bidsData } = await supabase
      .from("sale_lot_bids")
      .select("bidder_name, bidder_edrpou, bid_amount, is_winner")
      .eq("lot_id", l.id)
      .order("bid_amount", { ascending: false });
    setBids((bidsData ?? []) as Bid[]);

    if (l.lot_group_id) {
      const { data: prev } = await supabase
        .from("sale_lots")
        .select("id, title, value_amount, currency, status, attempt_number")
        .eq("lot_group_id", l.lot_group_id)
        .neq("id", l.id)
        .order("attempt_number", { ascending: false })
        .limit(1)
        .maybeSingle();
      setPrevLot(prev as PrevLot | null);
    }

    const { data: chatData } = await supabase
      .from("sale_lot_chat_messages")
      .select("id, role, content")
      .eq("lot_id", l.id)
      .order("created_at", { ascending: true });
    setChatMessages((chatData ?? []) as any);

    const { data: analysisData } = await supabase.from("sale_lot_document_analysis").select("*").eq("lot_id", l.id).maybeSingle();
    setAnalysis(analysisData);

    const { data: notesData } = await supabase.from("sale_lot_notes").select("*").eq("lot_id", l.id).order("created_at", { ascending: false });
    setNotes(notesData ?? []);

    // Фото — наживо з публічного API Prozorro.Продажі (той самий підхід,
    // що на /sales/[id]) — без проксі й без збереження в нашій базі.
    fetch(`https://procedure.prozorro.sale/api/procedures/${encodeURIComponent(l.id)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((raw) => {
        if (!raw?.documents) return;
        const images = raw.documents
          .filter((d: any) => typeof d.format === "string" && d.format.startsWith("image/") && d.url)
          .map((d: any) => ({
            url: d.url as string,
            title: (d.title?.uk_UA ?? d.title?.en_US ?? Object.values(d.title ?? {})[0] ?? "фото") as string,
          }));
        setPhotos(images);
      })
      .catch(() => {});
  }

  // useState-lazy-load-on-mount: панель монтується лише коли картку
  // розгорнуто (умовний рендер батьком), тож "on mount" тут і є "on expand".
  useState(() => {
    loadOnce();
  });

  async function sendChatMessage() {
    const text = chatInput.trim();
    if (!text || chatLoading) return;
    setChatError(null);
    setChatLoading(true);
    setChatInput("");
    setChatMessages((prev) => [...prev, { role: "user", content: text }]);
    try {
      const res = await fetch("/api/sale-lot-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lotId: l.id, message: text }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Помилка чату");
      setChatMessages((prev) => [...prev, { role: "assistant", content: body.reply }]);
    } catch (err: any) {
      setChatError(err.message);
      setChatInput(text);
      setChatMessages((prev) => prev.slice(0, -1));
    } finally {
      setChatLoading(false);
    }
  }

  async function addNote() {
    if (!noteDraft.author || !noteDraft.text) return;
    const { error } = await supabase.from("sale_lot_notes").insert({ lot_id: l.id, author_name: noteDraft.author, note_text: noteDraft.text });
    if (!error) {
      const { data: notesData } = await supabase.from("sale_lot_notes").select("*").eq("lot_id", l.id).order("created_at", { ascending: false });
      setNotes(notesData ?? []);
      setNoteDraft((prev) => ({ author: prev.author, text: "" }));
    }
  }

  async function requestAnalysis(force = false) {
    track("analyze_sale_documents_click", { lotId: l.id, source: "pipeline" });
    setAnalysisLoading(true);
    setAnalysisError(null);
    try {
      const res = await fetch("/api/analyze-sale-documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lotId: l.id, force }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Помилка аналізу");
      setAnalysis(body.analysis);
    } catch (err: any) {
      setAnalysisError(err.message);
    } finally {
      setAnalysisLoading(false);
    }
  }

  const isLease = /lease|rental/i.test(l.selling_method ?? "");
  const roiHref = `/sales/calculator?rent=${Math.round(l.value_amount ?? 0)}&title=${encodeURIComponent(l.title)}${
    pipelineItemId ? `&pipelineItemId=${pipelineItemId}` : ""
  }`;
  const prozorroHref = l.auction_id
    ? `https://prozorro.sale/auction/${encodeURIComponent(l.auction_id)}/`
    : `https://prozorro.sale/auction/?search=${encodeURIComponent(l.id)}`;

  return (
    <div style={{ background: GRAY_BG, borderRadius: 12, padding: "24px 28px" }}>
      <div style={{ marginBottom: 20, display: "flex", gap: 10, flexWrap: "wrap" }}>
        <a
          href={prozorroHref}
          target="_blank"
          rel="noopener noreferrer"
          style={{ display: "inline-flex", alignItems: "center", gap: 6, color: GREEN, fontSize: 13, fontWeight: 500, textDecoration: "none", background: "white", border: `1px solid ${LINE}`, borderRadius: 100, padding: "6px 14px" }}
        >
          Переглянути на Prozorro.Продажі ↗
        </a>
        <Link
          href={`/sales/${l.id}`}
          style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "#1C1B1A", fontSize: 13, fontWeight: 500, textDecoration: "none", background: "white", border: `1px solid ${LINE}`, borderRadius: 100, padding: "6px 14px" }}
        >
          Повна сторінка лота →
        </Link>
        {isLease && (
          <Link
            href={roiHref}
            style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "#1C1B1A", fontSize: 13, fontWeight: 500, textDecoration: "none", background: "white", border: `1px solid ${LINE}`, borderRadius: 100, padding: "6px 14px" }}
          >
            🧮 Порахувати ROI оренди →
          </Link>
        )}
        <DigestButton entityType="sale_lot" entityId={l.id} size="compact" />
      </div>

      {l.description && <p style={{ fontSize: 14, lineHeight: 1.6, color: "#1C1B1A", marginBottom: 20 }}>{l.description}</p>}

      {photos.length > 0 && (
        <div style={{ marginBottom: 24 }}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 10 }}>Фото ({photos.length})</div>
          <div style={{ display: "grid", gridTemplateColumns: photos.length === 1 ? "1fr" : "repeat(auto-fill, minmax(110px, 1fr))", gap: 8 }}>
            {photos.map((p, i) => (
              <button
                key={i}
                onClick={() => setLightboxIndex(i)}
                style={{ padding: 0, border: `1px solid ${LINE}`, borderRadius: 10, overflow: "hidden", cursor: "pointer", background: "white", aspectRatio: "4 / 3" }}
                title={p.title}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- зовнішнє зображення з Prozorro.Sale */}
                <img src={p.url} alt={p.title} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} loading="lazy" />
              </button>
            ))}
          </div>
        </div>
      )}

      {lightboxIndex !== null && photos[lightboxIndex] && (
        <div
          onClick={() => setLightboxIndex(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.85)", zIndex: 110, display: "flex", alignItems: "center", justifyContent: "center", cursor: "zoom-out", padding: 24 }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={photos[lightboxIndex].url}
            alt={photos[lightboxIndex].title}
            style={{ maxWidth: "100%", maxHeight: "100%", borderRadius: 8, cursor: "default" }}
            onClick={(e) => e.stopPropagation()}
          />
          {photos.length > 1 && (
            <>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex((i) => (i === null ? i : (i - 1 + photos.length) % photos.length));
                }}
                style={{ position: "absolute", left: 16, top: "50%", transform: "translateY(-50%)", width: 40, height: 40, borderRadius: "50%", border: "1px solid rgba(255,255,255,0.18)", background: "rgba(255,255,255,0.12)", backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)", color: "#fff", fontSize: 18, cursor: "pointer" }}
              >
                ‹
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex((i) => (i === null ? i : (i + 1) % photos.length));
                }}
                style={{ position: "absolute", right: 16, top: "50%", transform: "translateY(-50%)", width: 40, height: 40, borderRadius: "50%", border: "1px solid rgba(255,255,255,0.18)", background: "rgba(255,255,255,0.12)", backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)", color: "#fff", fontSize: 18, cursor: "pointer" }}
              >
                ›
              </button>
              <div style={{ position: "absolute", bottom: 20, left: "50%", transform: "translateX(-50%)", background: "rgba(255,255,255,0.12)", backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)", border: "1px solid rgba(255,255,255,0.18)", borderRadius: 100, padding: "5px 14px", color: "rgba(255,255,255,0.9)", fontSize: 13, fontVariantNumeric: "tabular-nums" }}>
                {lightboxIndex + 1} / {photos.length}
              </div>
            </>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setLightboxIndex(null);
            }}
            style={{ position: "absolute", top: 20, right: 20, width: 34, height: 34, borderRadius: "50%", border: "1px solid rgba(255,255,255,0.18)", background: "rgba(255,255,255,0.12)", backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)", color: "#fff", fontSize: 15, cursor: "pointer" }}
          >
            ✕
          </button>
        </div>
      )}

      <div style={{ background: "white", borderRadius: 10, padding: "16px 18px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 24 }}>
        <div>
          <div style={{ fontSize: 11, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>Продавець</div>
          {l.seller_edrpou ? (
            <Link href={`/sales/companies/${l.seller_edrpou}`} style={{ fontSize: 13.5, color: GREEN, textDecoration: "none" }}>
              {l.seller_name ?? "—"}
            </Link>
          ) : (
            <div style={{ fontSize: 13.5 }}>{l.seller_name ?? "—"}</div>
          )}
        </div>
        <div>
          <div style={{ fontSize: 11, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>Розташування</div>
          <div style={{ fontSize: 13.5 }}>{[l.region, l.locality].filter(Boolean).join(", ") || "—"}</div>
          {l.cadastral_number && <div style={{ fontSize: 11.5, color: MUTED, fontFamily: "monospace", marginTop: 2 }}>📍 {l.cadastral_number}</div>}
        </div>
        <div>
          <div style={{ fontSize: 11, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>Прийом заявок до</div>
          <div style={{ fontSize: 13.5 }}>{formatDate(l.tender_period_end)}</div>
        </div>
        <div>
          <div style={{ fontSize: 11, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>Початок аукціону</div>
          <div style={{ fontSize: 13.5 }}>{formatDate(l.auction_start)}</div>
        </div>
      </div>

      {prevLot && (
        <div style={{ border: `1px dashed ${LINE}`, borderRadius: 10, padding: "12px 16px", marginBottom: 24, fontSize: 13, background: "white" }}>
          <span style={{ color: MUTED }}>Повторний виставок — попередній торг: </span>
          <Link href={`/sales/${prevLot.id}`} style={{ color: GREEN }}>
            {prevLot.title.length > 60 ? prevLot.title.slice(0, 60) + "…" : prevLot.title}
          </Link>
          <span style={{ color: MUTED }}>
            {" "}
            ({STATUS_LABELS[prevLot.status ?? ""] ?? prevLot.status ?? "—"}, {formatMoney(prevLot.value_amount, prevLot.currency)})
          </span>
        </div>
      )}

      {bids.length > 0 && (
        <div style={{ marginBottom: 24 }}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 10 }}>
            Учасники торгу ({bids.length})
          </div>
          <div style={{ border: `1px solid ${LINE}`, borderRadius: 10, overflow: "hidden", background: "white" }}>
            {bids.map((b, i) => (
              <div
                key={i}
                style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", borderTop: i > 0 ? `1px solid ${LINE}` : undefined, background: b.is_winner ? "#E3F3E9" : undefined }}
              >
                <div style={{ fontSize: 13, fontWeight: b.is_winner ? 600 : 400 }}>
                  {b.is_winner && "🏆 "}
                  {b.bidder_name ?? "—"}
                </div>
                <div style={{ fontSize: 13, fontWeight: 600, color: b.is_winner ? GREEN : "#1C1B1A" }}>{formatMoney(b.bid_amount, l.currency)}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ marginBottom: 24, paddingTop: 4 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500 }}>📄 AI-аналіз документів</div>
          {analysis && (
            <button onClick={() => requestAnalysis(true)} disabled={analysisLoading} style={{ background: "none", border: "none", color: MUTED, fontSize: 12, cursor: "pointer", textDecoration: "underline" }}>
              оновити
            </button>
          )}
        </div>
        {!analysis && !analysisLoading && (
          <button onClick={() => requestAnalysis(false)} style={{ background: GREEN, color: "#fff", border: "none", padding: "10px 20px", borderRadius: 8, fontSize: 13.5, fontWeight: 500, cursor: "pointer" }}>
            Проаналізувати документи лота
          </button>
        )}
        {analysisLoading && <div style={{ color: MUTED, fontSize: 13.5 }}>Читаю документи й аналізую...</div>}
        {analysisError && <div style={{ color: "#991B1B", fontSize: 13, marginTop: 8 }}>{analysisError}</div>}
        {analysis && !analysisLoading && (
          <div style={{ fontSize: 13.5, lineHeight: 1.6, display: "flex", flexDirection: "column", gap: 10, background: "white", borderRadius: 10, padding: "14px 16px" }}>
            {analysis.summary && <div><b>Підсумок:</b> {analysis.summary}</div>}
            {analysis.key_terms && <div><b>Ключові умови:</b> {analysis.key_terms}</div>}
            {analysis.risks_notes && <div><b>⚠️ Ризики:</b> {analysis.risks_notes}</div>}
            <div style={{ color: MUTED, fontSize: 11.5 }}>Проаналізовано документів: {analysis.documents_analyzed}</div>
          </div>
        )}
      </div>

      <div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500 }}>💬 Запитай AI про лот</div>
          <a
            href={`https://t.me/tender_intel_newsBot?start=saleask_${l.id}`}
            target="_blank"
            rel="noreferrer"
            style={{ fontSize: 12, color: MUTED, textDecoration: "none", whiteSpace: "nowrap" }}
          >
            🤖 Запитати в Telegram
          </a>
        </div>
        {chatMessages.length === 0 && (
          <div style={{ color: MUTED, fontSize: 13, marginBottom: 12 }}>
            Наприклад: «Який строк оренди?», «Чи є обтяження?», «Хто переміг у попередній спробі?»
          </div>
        )}
        {chatMessages.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 14 }}>
            {chatMessages.map((m, i) => (
              <div
                key={m.id ?? i}
                style={{ alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "85%", background: m.role === "user" ? GREEN : "white", color: m.role === "user" ? "#fff" : "#1C1B1A", borderRadius: 12, padding: "9px 13px", fontSize: 13, lineHeight: 1.5, whiteSpace: "pre-wrap" }}
              >
                {m.content}
              </div>
            ))}
            {chatLoading && <div style={{ color: MUTED, fontSize: 12.5, alignSelf: "flex-start" }}>AI друкує…</div>}
          </div>
        )}
        {chatError && <div style={{ color: "#991B1B", fontSize: 13, marginBottom: 10 }}>{chatError}</div>}
        <div style={{ display: "flex", gap: 8 }}>
          <input
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendChatMessage();
              }
            }}
            placeholder="Постав питання про цей лот..."
            disabled={chatLoading}
            style={{ flex: 1, padding: "9px 13px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 13.5, background: "white" }}
          />
          <button
            onClick={sendChatMessage}
            disabled={chatLoading || !chatInput.trim()}
            style={{ background: GREEN, color: "#fff", border: "none", padding: "9px 18px", borderRadius: 8, fontSize: 13, fontWeight: 500, cursor: chatLoading || !chatInput.trim() ? "default" : "pointer", opacity: chatLoading || !chatInput.trim() ? 0.6 : 1 }}
          >
            Надіслати
          </button>
        </div>
      </div>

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
            style={{ padding: "9px 13px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 13.5, background: "white", width: 140 }}
          />
          <input
            placeholder="Нотатка..."
            value={noteDraft.text}
            onChange={(e) => setNoteDraft((prev) => ({ author: prev.author, text: e.target.value }))}
            style={{ padding: "9px 13px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 13.5, background: "white", flex: 1, minWidth: 160 }}
          />
          <button onClick={addNote} style={{ background: GREEN, color: "white", border: "none", padding: "10px 18px", borderRadius: 8, fontSize: 13, cursor: "pointer" }}>
            Додати
          </button>
        </div>
      </div>
    </div>
  );
}
