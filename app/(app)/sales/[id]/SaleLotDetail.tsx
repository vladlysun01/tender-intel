"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import DigestButton from "@/app/DigestButton";
import { track } from "@/lib/track";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

type SaleLot = {
  id: string;
  auction_id: string | null;
  title: string;
  description: string | null;
  selling_method: string | null;
  status: string | null;
  value_amount: number | null;
  currency: string | null;
  seller_name: string | null;
  seller_edrpou: string | null;
  region: string | null;
  locality: string | null;
  street_address: string | null;
  tender_period_end: string | null;
  auction_start: string | null;
  date_published: string | null;
  previous_auction_id: string | null;
  cadastral_number: string | null;
  lot_group_id: string | null;
  attempt_number: number | null;
};

type Bid = {
  bidder_name: string | null;
  bidder_edrpou: string | null;
  bid_amount: number | null;
  is_winner: boolean;
  date_submitted: string | null;
};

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

export default function SaleLotDetail({ id }: { id: string }) {
  const [lot, setLot] = useState<SaleLot | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [bids, setBids] = useState<Bid[]>([]);
  const [prevLot, setPrevLot] = useState<PrevLot | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  // Індекс, а не URL — так лайтбокс може гортати "далі/назад" по масиву
  // photos, не змушуючи користувача щоразу закривати й заново відкривати
  // окреме фото (за проханням користувача 2026-09-18).
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  // Показуємо "Назад до карти" лише якщо в цій сесії вкладки вже є
  // збережена позиція карти (ключ "salesMapView", той самий, що пише
  // app/(app)/sales/map/page.tsx) — тобто користувач реально був на карті,
  // а не прийшов сюди напряму з пошуку чи посилання. Клік поверне саме на
  // ту позицію камери (і той самий попап лота), а не на дефолтний вид.
  const [showMapBack, setShowMapBack] = useState(false);
  useEffect(() => {
    try {
      setShowMapBack(!!sessionStorage.getItem("salesMapView"));
    } catch {
      // ігноруємо — просто не покажемо кнопку
    }
  }, []);

  // Клавіатура для лайтбоксу фото — стрілки гортають, Escape закриває.
  useEffect(() => {
    if (lightboxIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightboxIndex(null);
      else if (e.key === "ArrowLeft") setLightboxIndex((i) => (i === null ? i : (i - 1 + photos.length) % photos.length));
      else if (e.key === "ArrowRight") setLightboxIndex((i) => (i === null ? i : (i + 1) % photos.length));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightboxIndex, photos.length]);

  const [chatMessages, setChatMessages] = useState<{ id?: string; role: string; content: string }[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<any>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  // Фото лота — НАЖИВО з публічного API Prozorro.Продажі, а не з нашої
  // бази: у CORS-заголовках там access-control-allow-origin: * (перевірено
  // напряму), тобто браузер користувача сам звертається до їхнього серверу
  // за конкретним лотом, коли той реально відкрив сторінку — без жодного
  // проксі й без збереження самих зображень у нас (ні бази, ні bandwidth
  // на нашому боці). documentType "illustration" / format image/* — це й
  // є фото, на відміну від договорів/сповіщень (pdf/docx) у тому ж масиві.
  useEffect(() => {
    setPhotos([]);
    fetch(`https://procedure.prozorro.sale/api/procedures/${encodeURIComponent(id)}`)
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
      .catch(() => {}); // немає фото чи Prozorro.Sale тимчасово недоступний — просто не показуємо блок
  }, [id]);

  useEffect(() => {
    track("sale_lot_view", { lotId: id });
    supabase
      .from("saved_lots")
      .select("id")
      .eq("lot_id", id)
      .maybeSingle()
      .then(({ data }) => setSaved(!!data));
    supabase
      .from("sale_lots")
      .select("*")
      .eq("id", id)
      .maybeSingle()
      .then(({ data }) => {
        if (!data) {
          setNotFound(true);
          setLoading(false);
          return;
        }
        const lotData = data as SaleLot;
        setLot(lotData);
        setLoading(false);

        supabase
          .from("sale_lot_bids")
          .select("bidder_name, bidder_edrpou, bid_amount, is_winner, date_submitted")
          .eq("lot_id", id)
          .order("bid_amount", { ascending: false })
          .then(({ data: bidsData }) => setBids((bidsData ?? []) as Bid[]));

        // "previousAuctionId" НІКОЛИ не був реальним полем API (перевірено
        // 2026-09-18) — той стовпець завжди null. Справжній механізм
        // повторних виставків — lot_group_id (спільний для всіх спроб
        // продажу того самого активу): знаходимо іншу спробу з тієї ж
        // групи, найближчу за attempt_number знизу.
        if (lotData.lot_group_id) {
          supabase
            .from("sale_lots")
            .select("id, title, value_amount, currency, status, attempt_number")
            .eq("lot_group_id", lotData.lot_group_id)
            .neq("id", id)
            .order("attempt_number", { ascending: false })
            .limit(1)
            .maybeSingle()
            .then(({ data: prev }) => setPrevLot(prev as PrevLot | null));
        }

        supabase
          .from("sale_lot_chat_messages")
          .select("id, role, content")
          .eq("lot_id", id)
          .order("created_at", { ascending: true })
          .then(({ data }) => setChatMessages((data ?? []) as any));

        supabase
          .from("sale_lot_document_analysis")
          .select("*")
          .eq("lot_id", id)
          .maybeSingle()
          .then(({ data }) => setAnalysis(data));
      });
  }, [id]);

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
        body: JSON.stringify({ lotId: id, message: text }),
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

  async function requestAnalysis(force = false) {
    setAnalysisLoading(true);
    setAnalysisError(null);
    try {
      const res = await fetch("/api/analyze-sale-documents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lotId: id, force }),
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

  async function toggleSave() {
    setSaving(true);
    if (saved) {
      await supabase.from("saved_lots").delete().eq("lot_id", id);
      setSaved(false);
    } else {
      await supabase.from("saved_lots").insert({ lot_id: id });
      setSaved(true);
      track("sales_pipeline_save", { lotId: id });
    }
    setSaving(false);
  }

  if (loading) return <div style={{ maxWidth: 800, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Завантаження...</div>;
  if (notFound || !lot) return <div style={{ maxWidth: 800, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Лот не знайдено.</div>;

  // "Завершено" з великою зеленою ціною = value_amount (СТАРТОВА ціна
  // аукціону) виглядало так, ніби це те, за скільки продали — реально
  // фінальна ціна перемоги часто в рази вища (учасники торгуються вгору)
  // і була видна лише глибоко внизу в списку учасників. Знайдено
  // користувачем 2026-09-18 на реальному прикладі: 38 400 ₴ стартова
  // проти 301 301 ₴ фінальної. Для завершених лотів з переможцем показуємо
  // саме фінальну ціну як головну, стартову — дрібним закресленим текстом.
  const winningBid = bids.find((b) => b.is_winner && b.bid_amount) ?? null;
  const isHistorical = lot.status === "complete" || lot.status === "cancelled" || lot.status === "unsuccessful";
  const statusDate = lot.auction_start ?? lot.tender_period_end ?? lot.date_published;

  return (
    <div style={{ maxWidth: 800, margin: "0 auto", padding: "40px 32px" }}>
      <div style={{ display: "flex", gap: 16 }}>
        {showMapBack && (
          <Link href="/sales/map" style={{ color: GREEN, fontSize: 13.5, fontWeight: 600 }}>← Назад до карти</Link>
        )}
        <Link href="/sales" style={{ color: MUTED, fontSize: 13.5 }}>← Усі аукціони</Link>
      </div>

      <div style={{ fontSize: 13, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, margin: "16px 0 8px" }}>
        Prozorro.Продажі{lot.auction_id ? ` · ${lot.auction_id}` : ""}
      </div>
      <h1 style={{ fontSize: 26, fontWeight: 500, marginBottom: 16, lineHeight: 1.35 }}>{lot.title}</h1>

      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 24, alignItems: "center" }}>
        <span style={{ background: GREEN, color: "#fff", padding: "5px 14px", borderRadius: 100, fontSize: 13, fontWeight: 600 }}>
          {winningBid ? `Продано за ${formatMoney(winningBid.bid_amount, lot.currency)}` : formatMoney(lot.value_amount, lot.currency)}
        </span>
        {winningBid && (
          <span style={{ color: MUTED, fontSize: 12.5, textDecoration: "line-through" }}>
            Стартова {formatMoney(lot.value_amount, lot.currency)}
          </span>
        )}
        {lot.status && (
          <span style={{ background: GRAY_BG, color: MUTED, padding: "5px 14px", borderRadius: 100, fontSize: 13 }}>
            {STATUS_LABELS[lot.status] ?? lot.status}
            {isHistorical && statusDate && ` · ${new Date(statusDate).toLocaleDateString("uk-UA", { month: "long", year: "numeric" })}`}
          </span>
        )}
        {/lease|rental/i.test(lot.selling_method ?? "") && (
          <Link
            href={`/sales/calculator?rent=${Math.round(lot.value_amount ?? 0)}&title=${encodeURIComponent(lot.title)}`}
            style={{ background: "#fff", border: `1px solid ${GREEN}`, color: GREEN, padding: "5px 14px", borderRadius: 100, fontSize: 13, fontWeight: 500, textDecoration: "none" }}
          >
            🧮 Порахувати ROI оренди
          </Link>
        )}
      </div>

      {photos.length > 0 && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: photos.length === 1 ? "1fr" : "repeat(auto-fill, minmax(140px, 1fr))",
            gap: 8,
            marginBottom: 24,
          }}
        >
          {photos.map((p, i) => (
            <button
              key={i}
              onClick={() => setLightboxIndex(i)}
              style={{
                padding: 0,
                border: `1px solid ${LINE}`,
                borderRadius: 10,
                overflow: "hidden",
                cursor: "pointer",
                background: GRAY_BG,
                aspectRatio: "4 / 3",
              }}
              title={p.title}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- зовнішнє зображення з Prozorro.Sale, свідомо без завантаження/оптимізації на нашому боці */}
              <img src={p.url} alt={p.title} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} loading="lazy" />
            </button>
          ))}
        </div>
      )}

      {lightboxIndex !== null && photos[lightboxIndex] && (
        <div
          onClick={() => setLightboxIndex(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.85)",
            zIndex: 50,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "zoom-out",
            padding: 24,
          }}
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
                title="Попереднє фото"
                style={{
                  position: "absolute",
                  left: 16,
                  top: "50%",
                  transform: "translateY(-50%)",
                  width: 44,
                  height: 44,
                  borderRadius: "50%",
                  border: "1px solid rgba(255,255,255,0.18)",
                  background: "rgba(255,255,255,0.12)",
                  backdropFilter: "blur(10px)",
                  WebkitBackdropFilter: "blur(10px)",
                  color: "#fff",
                  fontSize: 20,
                  cursor: "pointer",
                }}
              >
                ‹
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxIndex((i) => (i === null ? i : (i + 1) % photos.length));
                }}
                title="Наступне фото"
                style={{
                  position: "absolute",
                  right: 16,
                  top: "50%",
                  transform: "translateY(-50%)",
                  width: 44,
                  height: 44,
                  borderRadius: "50%",
                  border: "1px solid rgba(255,255,255,0.18)",
                  background: "rgba(255,255,255,0.12)",
                  backdropFilter: "blur(10px)",
                  WebkitBackdropFilter: "blur(10px)",
                  color: "#fff",
                  fontSize: 20,
                  cursor: "pointer",
                }}
              >
                ›
              </button>
              <div
                style={{
                  position: "absolute",
                  bottom: 20,
                  left: "50%",
                  transform: "translateX(-50%)",
                  background: "rgba(255,255,255,0.12)",
                  backdropFilter: "blur(10px)",
                  WebkitBackdropFilter: "blur(10px)",
                  border: "1px solid rgba(255,255,255,0.18)",
                  borderRadius: 100,
                  padding: "5px 14px",
                  color: "rgba(255,255,255,0.9)",
                  fontSize: 13,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {lightboxIndex + 1} / {photos.length}
              </div>
            </>
          )}

          <button
            onClick={(e) => {
              e.stopPropagation();
              setLightboxIndex(null);
            }}
            title="Закрити"
            style={{
              position: "absolute",
              top: 20,
              right: 20,
              width: 36,
              height: 36,
              borderRadius: "50%",
              border: "1px solid rgba(255,255,255,0.18)",
              background: "rgba(255,255,255,0.12)",
              backdropFilter: "blur(10px)",
              WebkitBackdropFilter: "blur(10px)",
              color: "#fff",
              fontSize: 16,
              cursor: "pointer",
            }}
          >
            ✕
          </button>
        </div>
      )}

      {lot.description && (
        <p style={{ fontSize: 14.5, lineHeight: 1.7, color: "#1C1B1A", marginBottom: 28 }}>{lot.description}</p>
      )}

      <div style={{ background: GRAY_BG, borderRadius: 14, padding: "20px 24px", display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, marginBottom: 24 }}>
        <div>
          <div style={{ fontSize: 11.5, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>Продавець</div>
          {lot.seller_edrpou ? (
            <Link href={`/sales/companies/${lot.seller_edrpou}`} style={{ fontSize: 14, color: GREEN, textDecoration: "none" }}>
              {lot.seller_name ?? "—"}
            </Link>
          ) : (
            <div style={{ fontSize: 14 }}>{lot.seller_name ?? "—"}</div>
          )}
          {lot.seller_edrpou && <div style={{ fontSize: 12.5, color: MUTED }}>ЄДРПОУ {lot.seller_edrpou}</div>}
        </div>
        <div>
          <div style={{ fontSize: 11.5, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>Розташування</div>
          <div style={{ fontSize: 14 }}>{[lot.region, lot.locality].filter(Boolean).join(", ") || "—"}</div>
          {lot.street_address && <div style={{ fontSize: 12.5, color: MUTED }}>{lot.street_address}</div>}
          {lot.cadastral_number && (
            <button
              onClick={() => navigator.clipboard?.writeText(lot.cadastral_number!)}
              title="Копіювати кадастровий номер"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                marginTop: 6,
                padding: "3px 8px",
                borderRadius: 6,
                border: `1px solid ${LINE}`,
                background: "#fff",
                fontFamily: "monospace",
                fontSize: 11.5,
                color: "#1C1B1A",
                cursor: "pointer",
              }}
            >
              📍 {lot.cadastral_number} ⧉
            </button>
          )}
        </div>
        <div>
          <div style={{ fontSize: 11.5, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>Прийом заявок до</div>
          <div style={{ fontSize: 14 }}>{formatDate(lot.tender_period_end)}</div>
        </div>
        <div>
          <div style={{ fontSize: 11.5, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, marginBottom: 3 }}>Початок аукціону</div>
          <div style={{ fontSize: 14 }}>{formatDate(lot.auction_start)}</div>
        </div>
      </div>

      {prevLot && (
        <div style={{ border: `1px dashed ${LINE}`, borderRadius: 12, padding: "14px 18px", marginBottom: 24, fontSize: 13.5 }}>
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
        <div style={{ marginBottom: 28 }}>
          <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
            Учасники торгу ({bids.length})
          </div>
          <div style={{ border: `1px solid ${LINE}`, borderRadius: 12, overflow: "hidden" }}>
            {bids.map((b, i) => (
              <div
                key={i}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  padding: "12px 16px",
                  borderTop: i > 0 ? `1px solid ${LINE}` : undefined,
                  background: b.is_winner ? "#E3F3E9" : undefined,
                }}
              >
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: b.is_winner ? 600 : 400 }}>
                    {b.is_winner && "🏆 "}
                    {b.bidder_name ?? "—"}
                  </div>
                  {b.bidder_edrpou && <div style={{ fontSize: 11.5, color: MUTED }}>ЄДРПОУ {b.bidder_edrpou}</div>}
                </div>
                <div style={{ fontSize: 13.5, fontWeight: 600, color: b.is_winner ? GREEN : "#1C1B1A" }}>
                  {formatMoney(b.bid_amount, lot.currency)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* AI-аналіз документів лота (договір/повідомлення про умови) */}
      <div style={{ background: GRAY_BG, borderRadius: 12, padding: "24px 28px", marginBottom: 24 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500 }}>
            📄 AI-аналіз документів
          </div>
          {analysis && (
            <button
              onClick={() => requestAnalysis(true)}
              disabled={analysisLoading}
              style={{ background: "none", border: "none", color: MUTED, fontSize: 12, cursor: "pointer", textDecoration: "underline" }}
            >
              оновити
            </button>
          )}
        </div>
        {!analysis && !analysisLoading && (
          <button
            onClick={() => requestAnalysis(false)}
            style={{ background: GREEN, color: "#fff", border: "none", padding: "10px 20px", borderRadius: 8, fontSize: 13.5, fontWeight: 500, cursor: "pointer" }}
          >
            Проаналізувати документи лота
          </button>
        )}
        {analysisLoading && <div style={{ color: MUTED, fontSize: 13.5 }}>Читаю документи й аналізую...</div>}
        {analysisError && <div style={{ color: "#991B1B", fontSize: 13, marginTop: 8 }}>{analysisError}</div>}
        {analysis && !analysisLoading && (
          <div style={{ fontSize: 13.5, lineHeight: 1.6, display: "flex", flexDirection: "column", gap: 12 }}>
            {analysis.summary && (
              <div><b>Підсумок:</b> {analysis.summary}</div>
            )}
            {analysis.key_terms && (
              <div><b>Ключові умови:</b> {analysis.key_terms}</div>
            )}
            {analysis.risks_notes && (
              <div><b>⚠️ Ризики:</b> {analysis.risks_notes}</div>
            )}
            <div style={{ color: MUTED, fontSize: 11.5 }}>Проаналізовано документів: {analysis.documents_analyzed}</div>
          </div>
        )}
      </div>

      {/* Чат "Запитай AI про лот" */}
      <div style={{ background: GRAY_BG, borderRadius: 12, padding: "24px 28px", marginBottom: 24 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 16 }}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500 }}>
            💬 Запитай AI про лот
          </div>
          {/* ROADMAP-14 — той самий чат, але в Telegram (app/api/telegram-webhook). */}
          <a
            href={`https://t.me/tender_intel_newsBot?start=saleask_${id}`}
            target="_blank"
            rel="noreferrer"
            style={{ fontSize: 12.5, color: MUTED, textDecoration: "none", whiteSpace: "nowrap" }}
          >
            🤖 Запитати в Telegram
          </a>
        </div>
        {chatMessages.length === 0 && (
          <div style={{ color: MUTED, fontSize: 13.5, marginBottom: 14 }}>
            Наприклад: «Який строк оренди?», «Чи є обтяження?», «Хто переміг у попередній спробі?»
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
                  background: m.role === "user" ? GREEN : "#fff",
                  color: m.role === "user" ? "#fff" : "#1C1B1A",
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
            {chatLoading && <div style={{ color: MUTED, fontSize: 13, alignSelf: "flex-start" }}>AI друкує…</div>}
          </div>
        )}
        {chatError && <div style={{ color: "#991B1B", fontSize: 13, marginBottom: 10 }}>{chatError}</div>}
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
            placeholder="Постав питання про цей лот..."
            disabled={chatLoading}
            style={{ flex: 1, padding: "10px 14px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14 }}
          />
          <button
            onClick={sendChatMessage}
            disabled={chatLoading || !chatInput.trim()}
            style={{
              background: GREEN,
              color: "#fff",
              border: "none",
              padding: "10px 20px",
              borderRadius: 8,
              fontSize: 13.5,
              fontWeight: 500,
              cursor: chatLoading || !chatInput.trim() ? "default" : "pointer",
              opacity: chatLoading || !chatInput.trim() ? 0.6 : 1,
            }}
          >
            Надіслати
          </button>
        </div>
      </div>

      {/* Реальний формат сторінки конкретного лота — /auction/{auctionId}/,
          підтверджено через індексацію пошуковиків (сам сайт за Cloudflare
          блокує програмні запити, curl/WebFetch тут не допомагають — але
          Google/Bing реально проіндексували сторінки саме в такому форматі
          з правильними назвами лотів). Без auction_id (рідкісний випадок,
          старі/неповні записи) — запасний варіант, загальний пошук. */}
      <a
        href={
          lot.auction_id
            ? `https://prozorro.sale/auction/${encodeURIComponent(lot.auction_id)}/`
            : `https://prozorro.sale/auction/?search=${encodeURIComponent(lot.id)}`
        }
        target="_blank"
        rel="noopener noreferrer"
        style={{ display: "inline-block", padding: "12px 24px", borderRadius: 100, background: GREEN, color: "#fff", fontSize: 14, fontWeight: 600, textDecoration: "none" }}
      >
        Знайти на Prozorro.Продажі →
      </a>
      <button
        onClick={toggleSave}
        disabled={saving}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          marginLeft: 12,
          padding: "12px 24px",
          borderRadius: 100,
          border: `1px solid ${saved ? "#D4A017" : GREEN}`,
          background: saved ? "#FDF3D8" : "#fff",
          color: saved ? "#8A6D00" : GREEN,
          fontSize: 14,
          fontWeight: 600,
          cursor: "pointer",
        }}
      >
        {saved ? "★ У конвеєрі" : "☆ Додати в конвеєр"}
      </button>
      <span style={{ marginLeft: 12, display: "inline-block" }}>
        <DigestButton entityType="sale_lot" entityId={id} />
      </span>
    </div>
  );
}
