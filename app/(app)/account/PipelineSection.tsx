"use client";

/**
 * app/(app)/account/PipelineSection.tsx
 *
 * "Мій конвеєр" переїхав із /pipeline у ЛК (2026-09-25, запит
 * користувача) — та сама канбан-логіка (drag&drop, стадії, командний
 * режим), плюс: картка розгортається в TenderDetailPanel (стадії,
 * аналітика, AI-чернетка, AI-аналіз документів, нотатки — усе, що
 * раніше жило лише на /dashboard), бейдж "можливий прибуток" після
 * розрахунку на калькуляторі, і "днів у цій стадії" — щоб застряглі
 * тендери було видно з першого погляду, навіть коли їх накопичується
 * багато (розгорнута лише ОДНА картка за раз — акордеон, той самий
 * принцип, що вже є на /dashboard, щоб сторінка лишалась охопною).
 */

import { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell } from "recharts";
import TenderDetailPanel from "@/app/TenderDetailPanel";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";
const AMBER = "#92400E";
const RED = "#991B1B";

type PipelineItem = {
  id: string; // saved_tenders.id
  tender_id: string;
  status: string;
  team_id: string | null;
  status_updated_at: string | null;
  assigned_to: string | null;
  loss_reason: string | null;
  calculated_profit: number | null;
  calculated_margin_pct: number | null;
  tenders: {
    id: string;
    title: string;
    status: string | null;
    estimated_value: number | null;
    currency: string | null;
    deadline: string | null;
    buyer_id: string | null;
    category: string | null;
    buyers: { name: string; region: string | null } | null;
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

const DEAD_TENDER_STATUSES = ["cancelled", "unsuccessful"];
const CLOSED_PIPELINE_STATUSES = ["won", "lost", "withdrawn"];
// Довше цього в незмінній стадії — вважаємо "застряглим", підсвічуємо.
const STALE_DAYS_THRESHOLD = 10;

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

// Колір бейджа прибутку за здоровʼям маржі — той самий принцип
// світлофора, що вже є в fit-score/win-score бейджах на сайті.
function profitColors(marginPct: number | null) {
  if (marginPct == null) return { bg: GRAY_BG, fg: MUTED };
  if (marginPct < 5) return { bg: "#FBE4E4", fg: RED };
  if (marginPct < 15) return { bg: "#FDF3D8", fg: AMBER };
  return { bg: "#E3F3E9", fg: GREEN };
}

export default function PipelineSection() {
  const [items, setItems] = useState<PipelineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [fitScores, setFitScores] = useState<Record<string, { fit_score: number; label: string } | null>>({});
  const [draftedTenderIds, setDraftedTenderIds] = useState<Set<string>>(new Set());
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const [team, setTeam] = useState<{ id: string; name: string } | null>(null);
  // Учасники команди — для вибору "Відповідальний" на картці (2026-09-26,
  // продовження плану "CRM для команди": хто саме веде цей тендер).
  const [teamMembers, setTeamMembers] = useState<{ userId: string; email: string | null }[]>([]);
  const [viewMode, setViewMode] = useState<"personal" | "team">("personal");
  // tender_id -> true, якщо цей тендер уже є копією в командному деску
  // (окремий рядок saved_tenders із team_id команди) — "поділитись" більше
  // НЕ переносить особистий рядок, а створює команді свою окрему копію,
  // щоб і в мене лишався, і в команди зʼявився (запит користувача,
  // 2026-09-26: "щоб він і в мене залишавсь і в команді його було видно").
  const [sharedTenderIds, setSharedTenderIds] = useState<Set<string>>(new Set());
  const [userId, setUserId] = useState<string | null>(null);
  // "Полетів у команду" — одноразова анімація на картці одразу після
  // успішного шерингу (запит користувача, 2026-09-26: "щоб це було
  // зрозуміло що щось відбулось після нажаття і все спрацювало"). flyKey
  // росте щоразу — форсує React перемонтувати елемент, щоб CSS-анімація
  // перезапускалась навіть при повторному шері того самого item.id.
  const [flyingId, setFlyingId] = useState<string | null>(null);
  const [flyKey, setFlyKey] = useState(0);
  // Деталі — модальне вікно, не inline-розгортання: канбан-колонка 250px
  // завузька для панелі зі стадіями/аналітикою/чернеткою (та сама панель,
  // що раніше жила в повноширинному рядку /dashboard).
  const [expandedItem, setExpandedItem] = useState<PipelineItem | null>(null);
  // Картка, що щойно впала у "Виграно" — на 900мс підсвічується зеленим
  // пульсом замість тихого переміщення (запит "прикольні фішки на свій смак").
  const [celebrateId, setCelebrateId] = useState<string | null>(null);

  const valueByStage = useMemo(() => {
    return COLUMNS.map((col) => {
      const value = items
        .filter((i) => i.status === col.key && i.tenders?.currency === "UAH")
        .reduce((sum, i) => sum + (i.tenders?.estimated_value ?? 0), 0);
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
      .from("saved_tenders")
      .select(
        "id, tender_id, status, team_id, status_updated_at, assigned_to, loss_reason, calculated_profit, calculated_margin_pct, tenders(id, title, status, estimated_value, currency, deadline, buyer_id, category, buyers(name, region))"
      )
      .order("created_at", { ascending: false });

    query = effectiveMode === "team" ? query.eq("team_id", activeTeam!.id) : query.eq("user_id", user.id).is("team_id", null);

    const { data, error } = await query;
    if (error) {
      console.error("Помилка завантаження pipeline:", error);
      setLoading(false);
      return;
    }

    const rows = (data ?? []) as any as PipelineItem[];
    setItems(rows);
    setLoading(false);

    // Для позначки "вже в команді" на особистих картках — окремий легкий
    // запит лише tender_id команди (не залежить від effectiveMode/viewMode,
    // щоб бейдж не зникав при перемиканні вкладки).
    if (activeTeam) {
      const { data: teamRows } = await supabase.from("saved_tenders").select("tender_id").eq("team_id", activeTeam.id);
      setSharedTenderIds(new Set((teamRows ?? []).map((r) => r.tender_id)));
    } else {
      setSharedTenderIds(new Set());
    }

    const tenderIds = rows.map((r) => r.tender_id);
    Promise.all(
      tenderIds.map(async (id) => {
        const { data: fs } = await supabase.rpc("get_fit_score", { p_tender_id: id });
        return [id, fs?.[0] ?? null] as const;
      })
    ).then((pairs) => setFitScores(Object.fromEntries(pairs)));

    if (tenderIds.length > 0) {
      const { data: drafts } = await supabase.from("ai_bid_drafts").select("tender_id").in("tender_id", tenderIds);
      setDraftedTenderIds(new Set((drafts ?? []).map((d) => d.tender_id)));
    }
  }, [viewMode]);

  useEffect(() => {
    track("pipeline_view", { viewMode, source: "account" });
    load();
  }, [load]);

  async function toggleShareWithTeam(item: PipelineItem) {
    if (!team || !userId) return;
    const alreadyShared = sharedTenderIds.has(item.tender_id);

    if (alreadyShared) {
      // Прибираємо тільки командну копію — особистий рядок (item) не чіпаємо.
      const { error } = await supabase.from("saved_tenders").delete().eq("team_id", team.id).eq("tender_id", item.tender_id);
      if (error) return;
      track("pipeline_unshare_from_team", { tenderId: item.tender_id });
    } else {
      // Окрема копія для команди — свій id, свій статус (стартує з поточного
      // особистого), особистий рядок item лишається як був.
      const { error } = await supabase
        .from("saved_tenders")
        .insert({ user_id: userId, tender_id: item.tender_id, team_id: team.id, status: item.status });
      if (error) {
        console.error("Не вдалось поділитись з командою:", error);
        return;
      }
      track("pipeline_share_with_team", { tenderId: item.tender_id });
      setFlyingId(item.id);
      setFlyKey((k) => k + 1);
      setTimeout(() => setFlyingId((f) => (f === item.id ? null : f)), 900);
    }
    load();
  }

  async function moveToStatus(item: PipelineItem, status: string) {
    if (item.status === status) return;

    // Причина програшу (2026-09-26, пункт 3 плану "CRM для команди") —
    // просимо коротку причину саме при переході в "Програно/відмова", щоб
    // з часом накопичити дані "чому найчастіше програємо" (ціна/дедлайн/
    // передумали тощо). window.prompt — навмисно мінімально, без окремого
    // модального вікна, щоб не гальмувати з простою фічею; скасування
    // (Cancel) не блокує сам перехід стадії, просто без причини.
    let lossReason: string | null = item.loss_reason ?? null;
    if (status === "lost") {
      const input = window.prompt("Коротко — чому програно? (напр.: ціна, дедлайн, передумали)", "");
      if (input !== null && input.trim()) lossReason = input.trim();
    }

    setItems((prev) =>
      prev.map((i) => (i.id === item.id ? { ...i, status, status_updated_at: new Date().toISOString(), loss_reason: lossReason } : i))
    );
    track("pipeline_status_change", { tenderId: item.tender_id, from: item.status, to: status });
    if (status === "won") {
      setCelebrateId(item.id);
      setTimeout(() => setCelebrateId((c) => (c === item.id ? null : c)), 900);
    }
    const { error } = await supabase
      .from("saved_tenders")
      .update({ status, status_updated_at: new Date().toISOString(), loss_reason: lossReason })
      .eq("id", item.id);
    if (error) load();
  }

  async function updateAssignee(item: PipelineItem, assignedTo: string) {
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, assigned_to: assignedTo || null } : i)));
    const { error } = await supabase.from("saved_tenders").update({ assigned_to: assignedTo || null }).eq("id", item.id);
    if (error) load();
  }

  if (loading) return <div style={{ color: MUTED, fontSize: 14, padding: "20px 0" }}>Завантаження...</div>;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginBottom: 20 }}>
        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500 }}>
          📋 {viewMode === "team" && team ? team.name : "Мій конвеєр тендерів"}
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
          Ще нема збережених тендерів. Натисни ★ на будь-якому тендері на{" "}
          <Link href="/dashboard" style={{ color: GREEN }}>списку тендерів</Link> — він з'явиться тут.
        </div>
      ) : (
        <>
          {/* Мобільний хінт + вужчі колонки з "пеком" наступної (2026-10-01,
              запит користувача: з телефону не видно, що це дошка з кількома
              стадіями, яку можна гортати вбік — фіксована ширина 320px майже
              повністю займала весь екран, не лишаючи натяку на продовження). */}
          <style>{`
            .pipeline-mobile-hint { display: none; }
            .pipeline-column { flex: 0 0 320px; }
            @media (max-width: 640px) {
              .pipeline-mobile-hint { display: flex; }
              .pipeline-board { scroll-snap-type: x mandatory; }
              .pipeline-column { flex: 0 0 82vw; scroll-snap-align: start; }
            }
          `}</style>
          <div className="pipeline-mobile-hint" style={{ alignItems: "center", gap: 6, color: MUTED, fontSize: 12.5, marginBottom: 10 }}>
            <span>👉</span>
            <span>Гортай вбік — тут кілька етапів: {COLUMNS.map((c) => c.label).join(" → ")}</span>
          </div>
        <div className="pipeline-board" style={{ display: "flex", gap: 14, overflowX: "auto", paddingBottom: 12 }}>
          {COLUMNS.map((col) => {
            const colItems = items.filter((i) => i.status === col.key);
            return (
              <div
                key={col.key}
                className="pipeline-column"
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
                {/* Гортається сама колонка (не вся сторінка) — щоб дошка
                    лишалась охопною навіть коли в одній стадії 100+ карток
                    (запит користувача, 2026-09-26). flex:1 + minHeight:0 —
                    стандартний прийом, щоб flex-дитина взагалі змогла
                    скролитись, а не просто розтягнутись під вміст. */}
                <div style={{ display: "flex", flexDirection: "column", gap: 8, overflowY: "auto", flex: 1, minHeight: 0, paddingRight: 4 }}>
                  {colItems.map((item) => {
                    const t = item.tenders;
                    if (!t) return null;
                    const dLeft = daysUntil(t.deadline);
                    const urgent = dLeft !== null && dLeft <= 3 && dLeft >= 0 && !CLOSED_PIPELINE_STATUSES.includes(item.status);
                    const overdue = dLeft !== null && dLeft < 0 && !CLOSED_PIPELINE_STATUSES.includes(item.status);
                    const isDead = DEAD_TENDER_STATUSES.includes(t.status ?? "") && !CLOSED_PIPELINE_STATUSES.includes(item.status);
                    const fit = fitScores[item.tender_id];
                    const hasDraft = draftedTenderIds.has(item.tender_id);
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
                          // Без цього flexbox стискав картки, щоб влізли всі одразу
                          // в контейнер, що гортається (flex:1/overflowY:auto на
                          // items-контейнері вище) — разом з overflow:hidden на
                          // самій картці це ХОВАЛО весь вміст нижче заголовка, а не
                          // просто стискало вигляд (знайдено користувачем
                          // скріншотом, 2026-09-26).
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
                            ⚠️ Тендер {t.status === "cancelled" ? "скасовано" : "не відбувся"}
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
                          {t.title.length > 160 ? t.title.slice(0, 160) + "…" : t.title}
                        </div>
                        <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 3 }}>
                          {t.buyers?.name ? (t.buyers.name.length > 60 ? t.buyers.name.slice(0, 60) + "…" : t.buyers.name) : "—"}
                        </div>
                        {t.buyers?.region && <div style={{ fontSize: 12, color: MUTED, marginBottom: 8 }}>{t.buyers.region}</div>}
                        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 10 }}>
                          <div style={{ fontSize: 15, color: GREEN, fontWeight: 600 }}>{formatMoney(t.estimated_value, t.currency)}</div>
                          {t.deadline && (
                            <div style={{ fontSize: 11.5, color: overdue ? RED : MUTED }}>до {formatDeadlineDate(t.deadline)}</div>
                          )}
                        </div>

                        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                          {item.calculated_profit != null && (
                            <span
                              style={{
                                fontSize: 10,
                                fontWeight: 700,
                                padding: "2px 6px",
                                borderRadius: 999,
                                background: profitColor.bg,
                                color: profitColor.fg,
                              }}
                              title={`Маржа ${item.calculated_margin_pct?.toFixed(1)}%`}
                            >
                              💰 {formatMoney(item.calculated_profit, "UAH")}
                            </span>
                          )}
                          {fit && (
                            <span
                              style={{
                                fontSize: 10,
                                fontWeight: 600,
                                padding: "2px 6px",
                                borderRadius: 999,
                                background: fit.fit_score >= 60 ? "#E3F3E9" : fit.fit_score >= 35 ? "#FDF3D8" : "#FBE4E4",
                                color: fit.fit_score >= 60 ? GREEN : fit.fit_score >= 35 ? "#8A6D00" : "#B33",
                              }}
                            >
                              Fit {fit.fit_score}
                            </span>
                          )}
                          {hasDraft && (
                            <span style={{ fontSize: 10, fontWeight: 600, padding: "2px 6px", borderRadius: 999, background: "#E3F0FB", color: "#1D5FA8" }}>✓ чернетка</span>
                          )}
                          {viewMode === "personal" && sharedTenderIds.has(item.tender_id) && (
                            <span style={{ fontSize: 10, fontWeight: 600, padding: "2px 6px", borderRadius: 999, background: "#E3F3E9", color: GREEN }} title={`Видно на деску команди "${team?.name ?? ""}"`}>
                              👥 у команді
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
                        </div>

                        <div style={{ display: "flex", gap: 12, marginTop: 8, alignItems: "center" }}>
                          <button
                            onClick={() => setExpandedItem(item)}
                            style={{
                              fontSize: 10.5,
                              color: isExpanded ? GREEN : GREEN,
                              background: "none",
                              border: "none",
                              cursor: "pointer",
                              padding: 0,
                              fontWeight: 600,
                            }}
                          >
                            Деталі →
                          </button>
                          {team && viewMode === "personal" && (
                            <button
                              onClick={() => toggleShareWithTeam(item)}
                              title={sharedTenderIds.has(item.tender_id) ? "Прибрати з командного деску" : `Поділитись з командою "${team.name}" (лишиться і в тебе)`}
                              style={{
                                fontSize: 10.5,
                                color: sharedTenderIds.has(item.tender_id) ? GREEN : MUTED,
                                fontWeight: sharedTenderIds.has(item.tender_id) ? 600 : 400,
                                background: "none",
                                border: "none",
                                cursor: "pointer",
                                padding: 0,
                              }}
                            >
                              {sharedTenderIds.has(item.tender_id) ? "✓ у команді" : "→ команді"}
                            </button>
                          )}
                        </div>

                        {/* Відповідальний — лише в командному перегляді (2026-09-26,
                            продовження "CRM для команди": хто саме веде цей тендер,
                            щоб не губилось "хто цим займається" на спільній картці). */}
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

                        {/* Перемістити стадію — ЛИШЕ мобільна альтернатива (клас
                            mobile-move-select, схований на десктопі медіа-запитом
                            нижче). HTML5 drag-and-drop (draggable/onDragStart вище)
                            не працює на дотик — на мобільному перетягнути картку
                            між колонками неможливо взагалі без цього (2026-09-26,
                            почато мобільну версію). */}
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
        </>
      )}

      {expandedItem?.tenders && (
        <div
          onClick={() => setExpandedItem(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(10,10,10,0.35)", backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)", zIndex: 90, display: "flex", justifyContent: "flex-end" }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: "#fff",
              width: "100%",
              maxWidth: 640,
              height: "100vh",
              overflowY: "auto",
              padding: "28px 28px 60px",
              boxShadow: "-12px 0 32px -8px rgba(28,27,26,0.25)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, marginBottom: 20 }}>
              <div style={{ fontWeight: 500, fontSize: 17, lineHeight: 1.35 }}>{expandedItem.tenders.title}</div>
              <button
                onClick={() => setExpandedItem(null)}
                style={{ background: "none", border: "none", fontSize: 22, cursor: "pointer", color: MUTED, flexShrink: 0 }}
              >
                ✕
              </button>
            </div>
            <TenderDetailPanel
              tender={{
                id: expandedItem.tenders.id,
                title: expandedItem.tenders.title,
                estimated_value: expandedItem.tenders.estimated_value,
                currency: expandedItem.tenders.currency,
                buyer_id: expandedItem.tenders.buyer_id,
                category: expandedItem.tenders.category,
              }}
              pipelineItemId={expandedItem.id}
            />
          </div>
        </div>
      )}
    </div>
  );
}
