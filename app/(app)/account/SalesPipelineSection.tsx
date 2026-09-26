"use client";

/**
 * app/(app)/account/SalesPipelineSection.tsx
 *
 * "Мій конвеєр лотів" переїхав із /sales/pipeline у ЛК (2026-09-25, запит
 * користувача — "те ж саме з конвеєром у продажах потрібно зробити") —
 * той самий канбан + розгортання картки в SaleLotDetailPanel (учасники
 * торгу, повторний виставок, AI-аналіз документів, AI-чат, фото), бейдж
 * "можлива дохідність" після розрахунку на калькуляторі ROI оренди.
 * Дзеркало app/(app)/account/PipelineSection.tsx, окрема копія тому, що
 * дані інші (saved_lots/sale_lots, не saved_tenders/tenders).
 */

import { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell } from "recharts";
import SaleLotDetailPanel from "@/app/SaleLotDetailPanel";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";
const AMBER = "#92400E";
const RED = "#991B1B";

type PipelineItem = {
  id: string; // saved_lots.id
  lot_id: string;
  status: string;
  team_id: string | null;
  status_updated_at: string | null;
  assigned_to: string | null;
  loss_reason: string | null;
  calculated_profit: number | null;
  calculated_margin_pct: number | null;
  sale_lots: {
    id: string;
    title: string;
    description: string | null;
    status: string | null;
    selling_method: string | null;
    value_amount: number | null;
    currency: string | null;
    tender_period_end: string | null;
    auction_start: string | null;
    region: string | null;
    locality: string | null;
    street_address: string | null;
    cadastral_number: string | null;
    seller_name: string | null;
    seller_edrpou: string | null;
    auction_id: string | null;
    lot_group_id: string | null;
  } | null;
};

const COLUMNS: { key: string; label: string }[] = [
  { key: "saved", label: "Збережено" },
  { key: "reviewing", label: "Розглядаю" },
  { key: "preparing", label: "Готую заявку" },
  { key: "submitted", label: "Подано" },
  { key: "won", label: "Виграно" },
  { key: "lost", label: "Програно / відмова" },
];

const DEAD_LOT_STATUSES = ["cancelled", "unsuccessful"];
const CLOSED_PIPELINE_STATUSES = ["won", "lost", "withdrawn"];
const STALE_DAYS_THRESHOLD = 10;

const METHOD_LABELS: Record<string, string> = {
  "smallPrivatization-dutch": "Мала приватизація",
  "landRental-english": "Оренда землі",
  "legacyBasicSell-english": "Продаж майна",
  "legacyRegulationsPropertyLease-english": "Оренда майна",
};

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

function daysUntil(deadline: string | null): number | null {
  if (!deadline) return null;
  return Math.ceil((new Date(deadline).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

function daysSince(iso: string | null): number | null {
  if (!iso) return null;
  return Math.floor((Date.now() - new Date(iso).getTime()) / (1000 * 60 * 60 * 24));
}

function formatDeadlineDate(iso: string | null): string | null {
  if (!iso) return null;
  return new Date(iso).toLocaleDateString("uk-UA", { day: "numeric", month: "short" });
}

function profitColors(marginPct: number | null) {
  if (marginPct == null) return { bg: GRAY_BG, fg: MUTED };
  if (marginPct < 5) return { bg: "#FBE4E4", fg: RED };
  if (marginPct < 15) return { bg: "#FDF3D8", fg: AMBER };
  return { bg: "#E3F3E9", fg: GREEN };
}

export default function SalesPipelineSection() {
  const [items, setItems] = useState<PipelineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const [team, setTeam] = useState<{ id: string; name: string } | null>(null);
  const [teamMembers, setTeamMembers] = useState<{ userId: string; email: string | null }[]>([]);
  const [viewMode, setViewMode] = useState<"personal" | "team">("personal");
  const [expandedItem, setExpandedItem] = useState<PipelineItem | null>(null);
  const [celebrateId, setCelebrateId] = useState<string | null>(null);
  // Той самий підхід, що в PipelineSection.tsx (тендери): "поділитись"
  // створює окрему командну копію, а не переносить особистий рядок.
  const [sharedLotIds, setSharedLotIds] = useState<Set<string>>(new Set());
  const [userId, setUserId] = useState<string | null>(null);
  // Той самий "летить у команду" бейдж, що й на тендерах (PipelineSection.tsx) —
  // клас .fly-to-team-badge/@keyframes fly-to-team спільні, в globals.css.
  const [flyingId, setFlyingId] = useState<string | null>(null);
  const [flyKey, setFlyKey] = useState(0);

  const valueByStage = useMemo(() => {
    return COLUMNS.map((col) => {
      const value = items
        .filter((i) => i.status === col.key && i.sale_lots?.currency === "UAH")
        .reduce((sum, i) => sum + (i.sale_lots?.value_amount ?? 0), 0);
      return { name: col.label, value };
    });
  }, [items]);
  const totalPipelineValue = valueByStage.reduce((s, c) => s + c.value, 0);

  const load = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) {
      setLoading(false);
      return;
    }

    setUserId(user.id);

    let activeTeam: { id: string; name: string } | null = null;
    const teamRes = await fetch("/api/team", { headers: { Authorization: `Bearer ${session.access_token}` } });
    const teamBody = await teamRes.json();
    activeTeam = teamBody.team ? { id: teamBody.team.id, name: teamBody.team.name } : null;
    setTeam(activeTeam);
    setTeamMembers(
      activeTeam ? (teamBody.members ?? []).map((m: any) => ({ userId: m.userId, email: m.email })) : []
    );

    const effectiveMode = activeTeam ? viewMode : "personal";

    let query = supabase
      .from("saved_lots")
      .select(
        "id, lot_id, status, team_id, status_updated_at, assigned_to, loss_reason, calculated_profit, calculated_margin_pct, sale_lots(id, title, description, status, selling_method, value_amount, currency, tender_period_end, auction_start, region, locality, street_address, cadastral_number, seller_name, seller_edrpou, auction_id, lot_group_id)"
      )
      .order("created_at", { ascending: false });

    query = effectiveMode === "team" ? query.eq("team_id", activeTeam!.id) : query.eq("user_id", user.id).is("team_id", null);

    const { data, error } = await query;
    if (error) {
      console.error("Помилка завантаження pipeline лотів:", error);
      setLoading(false);
      return;
    }

    setItems((data ?? []) as any as PipelineItem[]);
    setLoading(false);

    if (activeTeam) {
      const { data: teamRows } = await supabase.from("saved_lots").select("lot_id").eq("team_id", activeTeam.id);
      setSharedLotIds(new Set((teamRows ?? []).map((r) => r.lot_id)));
    } else {
      setSharedLotIds(new Set());
    }
  }, [viewMode]);

  useEffect(() => {
    track("sales_pipeline_view", { viewMode, source: "account" });
    load();
  }, [load]);

  async function toggleShareWithTeam(item: PipelineItem) {
    if (!team || !userId) return;
    const alreadyShared = sharedLotIds.has(item.lot_id);

    if (alreadyShared) {
      const { error } = await supabase.from("saved_lots").delete().eq("team_id", team.id).eq("lot_id", item.lot_id);
      if (error) return;
      track("sales_pipeline_unshare_from_team", { lotId: item.lot_id });
    } else {
      const { error } = await supabase
        .from("saved_lots")
        .insert({ user_id: userId, lot_id: item.lot_id, team_id: team.id, status: item.status });
      if (error) {
        console.error("Не вдалось поділитись з командою:", error);
        return;
      }
      track("sales_pipeline_share_with_team", { lotId: item.lot_id });
      setFlyingId(item.id);
      setFlyKey((k) => k + 1);
      setTimeout(() => setFlyingId((f) => (f === item.id ? null : f)), 900);
    }
    load();
  }

  async function moveToStatus(item: PipelineItem, status: string) {
    if (item.status === status) return;

    let lossReason: string | null = item.loss_reason ?? null;
    if (status === "lost") {
      const input = window.prompt("Коротко — чому програно? (напр.: ціна, дедлайн, передумали)", "");
      if (input !== null && input.trim()) lossReason = input.trim();
    }

    setItems((prev) =>
      prev.map((i) => (i.id === item.id ? { ...i, status, status_updated_at: new Date().toISOString(), loss_reason: lossReason } : i))
    );
    track("sales_pipeline_status_change", { lotId: item.lot_id, from: item.status, to: status });
    if (status === "won") {
      setCelebrateId(item.id);
      setTimeout(() => setCelebrateId((c) => (c === item.id ? null : c)), 900);
    }
    const { error } = await supabase
      .from("saved_lots")
      .update({ status, status_updated_at: new Date().toISOString(), loss_reason: lossReason })
      .eq("id", item.id);
    if (error) load();
  }

  async function updateAssignee(item: PipelineItem, assignedTo: string) {
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, assigned_to: assignedTo || null } : i)));
    const { error } = await supabase.from("saved_lots").update({ assigned_to: assignedTo || null }).eq("id", item.id);
    if (error) load();
  }

  if (loading) return <div style={{ color: MUTED, fontSize: 14, padding: "20px 0" }}>Завантаження...</div>;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginBottom: 20 }}>
        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500 }}>
          🏛 {viewMode === "team" && team ? team.name : "Мій конвеєр лотів"}
        </div>
        {team ? (
          <div style={{ display: "flex", background: GRAY_BG, borderRadius: 100, padding: 4 }}>
            {(["personal", "team"] as const).map((m) => (
              <button
                key={m}
                onClick={() => setViewMode(m)}
                style={{
                  padding: "6px 14px",
                  borderRadius: 100,
                  border: "none",
                  fontSize: 12.5,
                  fontWeight: 500,
                  cursor: "pointer",
                  background: viewMode === m ? GREEN : "transparent",
                  color: viewMode === m ? "#fff" : MUTED,
                }}
              >
                {m === "personal" ? "Особисто" : "Команда"}
              </button>
            ))}
          </div>
        ) : (
          <Link href="/team" style={{ fontSize: 13, color: GREEN }}>
            + Створити команду
          </Link>
        )}
      </div>

      {items.length > 0 && totalPipelineValue > 0 && (
        <div style={{ background: GRAY_BG, borderRadius: 14, padding: "16px 16px 6px", marginBottom: 20 }}>
          <div style={{ fontSize: 12, color: MUTED, marginBottom: 10 }}>
            Вартість у роботі по стадіях: <b style={{ color: "#1C1B1A" }}>{new Intl.NumberFormat("uk-UA").format(totalPipelineValue)} ₴</b> (лише UAH)
          </div>
          <ResponsiveContainer width="100%" height={110}>
            <BarChart data={valueByStage} margin={{ left: -10, right: 16 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={LINE} />
              <XAxis dataKey="name" tick={{ fontSize: 10, fill: MUTED }} />
              <YAxis tick={{ fontSize: 10, fill: MUTED }} tickFormatter={(v) => new Intl.NumberFormat("uk-UA", { notation: "compact" }).format(v)} />
              <Tooltip formatter={(v: number) => [new Intl.NumberFormat("uk-UA").format(v) + " ₴", ""]} labelStyle={{ color: "#1C1B1A" }} />
              <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                {valueByStage.map((_, i) => (
                  <Cell key={i} fill={GREEN} fillOpacity={0.5 + i * 0.08} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {items.length === 0 ? (
        <div style={{ color: MUTED, fontSize: 14, padding: "20px 0" }}>
          Ще нема збережених лотів. Натисни "☆ Додати в конвеєр" на будь-якому лоті на{" "}
          <Link href="/sales" style={{ color: GREEN }}>сторінці Продажів</Link> — він з'явиться тут.
        </div>
      ) : (
        <div style={{ display: "flex", gap: 14, overflowX: "auto", paddingBottom: 12 }}>
          {COLUMNS.map((col) => {
            const colItems = items.filter((i) => i.status === col.key);
            return (
              <div
                key={col.key}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOverColumn(col.key);
                }}
                onDragLeave={() => setDragOverColumn((c) => (c === col.key ? null : c))}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOverColumn(null);
                  const itemId = e.dataTransfer.getData("text/plain");
                  const item = items.find((i) => i.id === itemId);
                  if (item) moveToStatus(item, col.key);
                }}
                style={{
                  flex: "0 0 320px",
                  background: dragOverColumn === col.key ? "#E8F3EC" : GRAY_BG,
                  borderRadius: 14,
                  padding: "14px 12px",
                  minHeight: 160,
                  maxHeight: 640,
                  display: "flex",
                  flexDirection: "column",
                  transition: "background .15s",
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 600, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, padding: "4px 6px 10px", flexShrink: 0 }}>
                  {col.label} <span style={{ color: LINE }}>·</span> {colItems.length}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8, overflowY: "auto", flex: 1, minHeight: 0, paddingRight: 4 }}>
                  {colItems.map((item) => {
                    const l = item.sale_lots;
                    if (!l) return null;
                    const dLeft = daysUntil(l.tender_period_end);
                    const urgent = dLeft !== null && dLeft <= 3 && dLeft >= 0 && !CLOSED_PIPELINE_STATUSES.includes(item.status);
                    const overdue = dLeft !== null && dLeft < 0 && !CLOSED_PIPELINE_STATUSES.includes(item.status);
                    const isDead = DEAD_LOT_STATUSES.includes(l.status ?? "") && !CLOSED_PIPELINE_STATUSES.includes(item.status);
                    const stale = !CLOSED_PIPELINE_STATUSES.includes(item.status) && (daysSince(item.status_updated_at) ?? 0) >= STALE_DAYS_THRESHOLD;
                    const profitColor = profitColors(item.calculated_margin_pct);
                    const isExpanded = expandedItem?.id === item.id;
                    const isCelebrating = celebrateId === item.id;
                    const isFlying = flyingId === item.id;

                    return (
                      <div
                        key={item.id}
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData("text/plain", item.id)}
                        className="card-lift"
                        style={{
                          position: "relative",
                          overflow: "hidden",
                          // Той самий фікс, що в PipelineSection.tsx (тендери) —
                          // без flexShrink:0 flexbox стискав картки, щоб влізли всі
                          // одразу в контейнер, що гортається, і overflow:hidden на
                          // самій картці ховав вміст нижче заголовка.
                          flexShrink: 0,
                          background: "#fff",
                          border: `1px solid ${isDead ? "#E8B4B4" : isExpanded ? GREEN : LINE}`,
                          borderRadius: 12,
                          padding: "22px 20px",
                          cursor: "grab",
                          transition: "box-shadow .3s ease, border-color .2s ease",
                          boxShadow: isCelebrating
                            ? "0 0 0 4px rgba(31,122,77,0.25)"
                            : "0 6px 14px -10px rgba(15,20,18,0.18)",
                        }}
                      >
                        {isFlying && (
                          <div key={flyKey} className="fly-to-team-badge">
                            👥 → команді
                          </div>
                        )}
                        {isDead && (
                          <div style={{ fontSize: 11, color: RED, fontWeight: 600, marginBottom: 6 }}>
                            ⚠️ Лот {l.status === "cancelled" ? "скасовано" : "не відбувся"}
                          </div>
                        )}
                        {item.status === "lost" && item.loss_reason && (
                          <div style={{ fontSize: 11, color: MUTED, fontStyle: "italic", marginBottom: 6 }}>
                            Причина: {item.loss_reason}
                          </div>
                        )}
                        <div
                          onClick={() => setExpandedItem(item)}
                          style={{ fontSize: 14.5, fontWeight: 500, color: "#1C1B1A", marginBottom: 8, lineHeight: 1.4, cursor: "pointer" }}
                        >
                          {l.title.length > 160 ? l.title.slice(0, 160) + "…" : l.title}
                        </div>
                        <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 3 }}>
                          {METHOD_LABELS[l.selling_method ?? ""] ?? l.selling_method ?? "—"}
                        </div>
                        {l.region && <div style={{ fontSize: 12, color: MUTED, marginBottom: 8 }}>{[l.region, l.locality].filter(Boolean).join(", ")}</div>}
                        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 10 }}>
                          <div style={{ fontSize: 15, color: GREEN, fontWeight: 600 }}>{formatMoney(l.value_amount, l.currency)}</div>
                          {l.tender_period_end && (
                            <div style={{ fontSize: 11.5, color: overdue ? RED : MUTED }}>до {formatDeadlineDate(l.tender_period_end)}</div>
                          )}
                        </div>

                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                          {item.calculated_profit != null && (
                            <span
                              style={{ fontSize: 10, fontWeight: 700, padding: "2px 6px", borderRadius: 999, background: profitColor.bg, color: profitColor.fg }}
                              title={`Дохідність ${item.calculated_margin_pct?.toFixed(1)}%`}
                            >
                              💰 {formatMoney(item.calculated_profit, "UAH")}/рік
                            </span>
                          )}
                          {(urgent || overdue) && (
                            <span style={{ fontSize: 10, fontWeight: 600, padding: "2px 6px", borderRadius: 999, background: "#FBE4E4", color: RED }}>
                              {overdue ? "дедлайн минув" : `${dLeft} дн. до дедлайну`}
                            </span>
                          )}
                          {stale && (
                            <span style={{ fontSize: 10, fontWeight: 600, padding: "2px 6px", borderRadius: 999, background: "#FDF3D8", color: AMBER }} title="Давно без руху">
                              🕓 {daysSince(item.status_updated_at)} дн. тут
                            </span>
                          )}
                          {viewMode === "personal" && sharedLotIds.has(item.lot_id) && (
                            <span style={{ fontSize: 10, fontWeight: 600, padding: "2px 6px", borderRadius: 999, background: "#E3F3E9", color: GREEN }} title={`Видно на деску команди "${team?.name ?? ""}"`}>
                              👥 у команді
                            </span>
                          )}
                        </div>

                        <div style={{ display: "flex", gap: 12, marginTop: 8, alignItems: "center" }}>
                          <button
                            onClick={() => setExpandedItem(item)}
                            style={{ fontSize: 10.5, color: GREEN, background: "none", border: "none", cursor: "pointer", padding: 0, fontWeight: 600 }}
                          >
                            Деталі →
                          </button>
                          {team && viewMode === "personal" && (
                            <button
                              onClick={() => toggleShareWithTeam(item)}
                              title={sharedLotIds.has(item.lot_id) ? "Прибрати з командного деску" : `Поділитись з командою "${team.name}" (лишиться і в тебе)`}
                              style={{
                                fontSize: 10.5,
                                color: sharedLotIds.has(item.lot_id) ? GREEN : MUTED,
                                fontWeight: sharedLotIds.has(item.lot_id) ? 600 : 400,
                                background: "none",
                                border: "none",
                                cursor: "pointer",
                                padding: 0,
                              }}
                            >
                              {sharedLotIds.has(item.lot_id) ? "✓ у команді" : "→ команді"}
                            </button>
                          )}
                        </div>

                        {viewMode === "team" && teamMembers.length > 0 && (
                          <select
                            value={item.assigned_to ?? ""}
                            onChange={(e) => updateAssignee(item, e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            style={{
                              marginTop: 8,
                              width: "100%",
                              fontSize: 11,
                              color: item.assigned_to ? "#1C1B1A" : MUTED,
                              background: GRAY_BG,
                              border: `1px solid ${LINE}`,
                              borderRadius: 6,
                              padding: "4px 6px",
                              cursor: "pointer",
                            }}
                          >
                            <option value="">— відповідальний не призначений —</option>
                            {teamMembers.map((m) => (
                              <option key={m.userId} value={m.userId}>
                                {m.email ?? m.userId}
                              </option>
                            ))}
                          </select>
                        )}

                        {/* Мобільна альтернатива drag-and-drop — той самий підхід,
                            що в PipelineSection.tsx (тендери), .mobile-move-select
                            в globals.css. */}
                        <select
                          className="mobile-move-select"
                          value={item.status}
                          onChange={(e) => moveToStatus(item, e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            marginTop: 8,
                            width: "100%",
                            fontSize: 12,
                            fontWeight: 500,
                            color: GREEN,
                            background: "#EAF3EE",
                            border: `1px solid ${GREEN}`,
                            borderRadius: 6,
                            padding: "6px 8px",
                            cursor: "pointer",
                          }}
                        >
                          {COLUMNS.map((c) => (
                            <option key={c.key} value={c.key}>
                              Перемістити: {c.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {expandedItem?.sale_lots && (
        <div
          onClick={() => setExpandedItem(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(10,10,10,0.35)", backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)", zIndex: 90, display: "flex", justifyContent: "flex-end" }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: "#fff", width: "100%", maxWidth: 640, height: "100vh", overflowY: "auto", padding: "28px 28px 60px", boxShadow: "-12px 0 32px -8px rgba(28,27,26,0.25)" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, marginBottom: 20 }}>
              <div style={{ fontWeight: 500, fontSize: 17, lineHeight: 1.35 }}>{expandedItem.sale_lots.title}</div>
              <button onClick={() => setExpandedItem(null)} style={{ background: "none", border: "none", fontSize: 22, cursor: "pointer", color: MUTED, flexShrink: 0 }}>
                ✕
              </button>
            </div>
            <SaleLotDetailPanel
              lot={{
                id: expandedItem.sale_lots.id,
                title: expandedItem.sale_lots.title,
                description: expandedItem.sale_lots.description,
                value_amount: expandedItem.sale_lots.value_amount,
                currency: expandedItem.sale_lots.currency,
                selling_method: expandedItem.sale_lots.selling_method,
                seller_edrpou: expandedItem.sale_lots.seller_edrpou,
                seller_name: expandedItem.sale_lots.seller_name,
                region: expandedItem.sale_lots.region,
                locality: expandedItem.sale_lots.locality,
                street_address: expandedItem.sale_lots.street_address,
                cadastral_number: expandedItem.sale_lots.cadastral_number,
                tender_period_end: expandedItem.sale_lots.tender_period_end,
                auction_start: expandedItem.sale_lots.auction_start,
                auction_id: expandedItem.sale_lots.auction_id,
                lot_group_id: expandedItem.sale_lots.lot_group_id,
              }}
              pipelineItemId={expandedItem.id}
            />
          </div>
        </div>
      )}
    </div>
  );
}
