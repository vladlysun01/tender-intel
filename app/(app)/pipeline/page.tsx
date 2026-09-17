"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Cell } from "recharts";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

type PipelineItem = {
  id: string; // saved_tenders.id
  tender_id: string;
  status: string;
  team_id: string | null;
  tenders: {
    id: string;
    title: string;
    status: string | null; // прозорівський статус тендеру (active/cancelled/unsuccessful тощо)
    estimated_value: number | null;
    currency: string | null;
    deadline: string | null;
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

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

function daysUntil(deadline: string | null): number | null {
  if (!deadline) return null;
  return Math.ceil((new Date(deadline).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

export default function PipelinePage() {
  const [items, setItems] = useState<PipelineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [fitScores, setFitScores] = useState<Record<string, { fit_score: number; label: string } | null>>({});
  const [draftedTenderIds, setDraftedTenderIds] = useState<Set<string>>(new Set());
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const [team, setTeam] = useState<{ id: string; name: string } | null>(null);
  const [viewMode, setViewMode] = useState<"personal" | "team">("personal");

  // Сума вартості тендерів "у роботі" по стадіях — з уже завантажених
  // items, без окремого запиту. Тільки UAH (валюти не конвертуємо).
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
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) {
      setLoading(false);
      return;
    }

    let activeTeam: { id: string; name: string } | null = null;
    const teamRes = await fetch("/api/team", { headers: { Authorization: `Bearer ${session.access_token}` } });
    const teamBody = await teamRes.json();
    activeTeam = teamBody.team ? { id: teamBody.team.id, name: teamBody.team.name } : null;
    setTeam(activeTeam);

    // Немає команди — незалежно від обраного режиму показуємо особисте.
    const effectiveMode = activeTeam ? viewMode : "personal";

    let query = supabase
      .from("saved_tenders")
      .select(
        "id, tender_id, status, team_id, tenders(id, title, status, estimated_value, currency, deadline, buyers(name, region))"
      )
      .order("created_at", { ascending: false });

    query =
      effectiveMode === "team"
        ? query.eq("team_id", activeTeam!.id)
        : query.eq("user_id", user.id).is("team_id", null);

    const { data, error } = await query;

    if (error) {
      console.error("Помилка завантаження pipeline:", error);
      setLoading(false);
      return;
    }

    const rows = (data ?? []) as any as PipelineItem[];
    setItems(rows);
    setLoading(false);

    // Fit Score і статус чернетки — окремо, паралельно, не блокуємо перший рендер.
    const tenderIds = rows.map((r) => r.tender_id);
    Promise.all(
      tenderIds.map(async (id) => {
        const { data: fs } = await supabase.rpc("get_fit_score", { p_tender_id: id });
        return [id, fs?.[0] ?? null] as const;
      })
    ).then((pairs) => setFitScores(Object.fromEntries(pairs)));

    if (tenderIds.length > 0) {
      const { data: drafts } = await supabase
        .from("ai_bid_drafts")
        .select("tender_id")
        .in("tender_id", tenderIds);
      setDraftedTenderIds(new Set((drafts ?? []).map((d) => d.tender_id)));
    }
  }, [viewMode]);

  useEffect(() => {
    track("pipeline_view", { viewMode });
    load();
  }, [load]);

  async function toggleShareWithTeam(item: PipelineItem) {
    if (!team) return;
    const newTeamId = item.team_id ? null : team.id;
    const { error } = await supabase.from("saved_tenders").update({ team_id: newTeamId }).eq("id", item.id);
    if (error) {
      console.error("Не вдалось змінити спільний доступ:", error);
      return;
    }
    track(newTeamId ? "pipeline_share_with_team" : "pipeline_unshare_from_team", { tenderId: item.tender_id });
    load();
  }

  async function moveToStatus(item: PipelineItem, status: string) {
    if (item.status === status) return;
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, status } : i)));
    track("pipeline_status_change", { tenderId: item.tender_id, from: item.status, to: status });
    const { error } = await supabase
      .from("saved_tenders")
      .update({ status, status_updated_at: new Date().toISOString() })
      .eq("id", item.id);
    if (error) {
      console.error("Не вдалось оновити статус:", error);
      load(); // відкат до реального стану при помилці
    }
  }

  if (loading) {
    return (
      <div style={{ maxWidth: 1300, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Завантаження...</div>
    );
  }

  return (
    <div style={{ maxWidth: 1300, margin: "0 auto", padding: "40px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 8 }}>
        Bid Pipeline
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginBottom: 24 }}>
        <h1 style={{ fontSize: 28, fontWeight: 500 }}>{viewMode === "team" && team ? team.name : "Мій конвеєр тендерів"}</h1>
        {team ? (
          <div style={{ display: "flex", background: GRAY_BG, borderRadius: 100, padding: 4 }}>
            {(["personal", "team"] as const).map((m) => (
              <button
                key={m}
                onClick={() => setViewMode(m)}
                style={{
                  padding: "7px 16px",
                  borderRadius: 100,
                  border: "none",
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: "pointer",
                  background: viewMode === m ? GREEN : "transparent",
                  color: viewMode === m ? "#fff" : MUTED,
                }}
              >
                {m === "personal" ? "Особисто" : `Команда`}
              </button>
            ))}
          </div>
        ) : (
          <Link href="/team" style={{ fontSize: 13.5, color: GREEN }}>
            + Створити команду
          </Link>
        )}
      </div>

      {items.length > 0 && totalPipelineValue > 0 && (
        <div style={{ background: GRAY_BG, borderRadius: 14, padding: "20px 20px 8px", marginBottom: 28 }}>
          <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 4 }}>
            Вартість у роботі по стадіях
          </div>
          <div style={{ fontSize: 13, color: MUTED, marginBottom: 12 }}>
            Разом: {new Intl.NumberFormat("uk-UA").format(totalPipelineValue)} ₴ (лише тендери в UAH)
          </div>
          <ResponsiveContainer width="100%" height={140}>
            <BarChart data={valueByStage} margin={{ left: -10, right: 16 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={LINE} />
              <XAxis dataKey="name" tick={{ fontSize: 10.5, fill: MUTED }} />
              <YAxis tick={{ fontSize: 10.5, fill: MUTED }} tickFormatter={(v) => new Intl.NumberFormat("uk-UA", { notation: "compact" }).format(v)} />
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
        <div style={{ color: MUTED, fontSize: 14, padding: "40px 0" }}>
          Ще нема збережених тендерів. Збережи тендер на{" "}
          <Link href="/dashboard" style={{ color: GREEN }}>дашборді</Link> — він з'явиться тут.
        </div>
      ) : (
        <div style={{ display: "flex", gap: 16, overflowX: "auto", paddingBottom: 20 }}>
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
                  flex: "0 0 260px",
                  background: dragOverColumn === col.key ? "#E8F3EC" : GRAY_BG,
                  borderRadius: 14,
                  padding: "12px 10px",
                  minHeight: 200,
                  transition: "background .15s",
                }}
              >
                <div style={{ fontSize: 12.5, fontWeight: 600, color: MUTED, textTransform: "uppercase", letterSpacing: 0.5, padding: "4px 6px 12px" }}>
                  {col.label} <span style={{ color: LINE }}>·</span> {colItems.length}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  {colItems.map((item) => {
                    const t = item.tenders;
                    if (!t) return null;
                    const dLeft = daysUntil(t.deadline);
                    const urgent = dLeft !== null && dLeft <= 3 && dLeft >= 0 && !CLOSED_PIPELINE_STATUSES.includes(item.status);
                    const overdue = dLeft !== null && dLeft < 0 && !CLOSED_PIPELINE_STATUSES.includes(item.status);
                    const isDead = DEAD_TENDER_STATUSES.includes(t.status ?? "") && !CLOSED_PIPELINE_STATUSES.includes(item.status);
                    const fit = fitScores[item.tender_id];
                    const hasDraft = draftedTenderIds.has(item.tender_id);

                    return (
                      <div
                        key={item.id}
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData("text/plain", item.id)}
                        className="card-lift"
                        style={{
                          background: "#fff",
                          border: `1px solid ${isDead ? "#E8B4B4" : LINE}`,
                          borderRadius: 10,
                          padding: "10px 12px",
                          cursor: "grab",
                        }}
                      >
                        {isDead && (
                          <div style={{ fontSize: 10.5, color: "#B33", fontWeight: 600, marginBottom: 4 }}>
                            ⚠️ Тендер {t.status === "cancelled" ? "скасовано" : "не відбувся"}
                          </div>
                        )}
                        <Link
                          href={`/tenders/${t.id}`}
                          style={{ fontSize: 13, fontWeight: 500, color: "#1C1B1A", display: "block", marginBottom: 6, lineHeight: 1.35 }}
                        >
                          {t.title.length > 90 ? t.title.slice(0, 90) + "…" : t.title}
                        </Link>
                        <div style={{ fontSize: 11.5, color: MUTED, marginBottom: 6 }}>
                          {t.buyers?.name ? (t.buyers.name.length > 40 ? t.buyers.name.slice(0, 40) + "…" : t.buyers.name) : "—"}
                        </div>
                        <div style={{ fontSize: 11.5, color: GREEN, fontWeight: 600, marginBottom: 6 }}>
                          {formatMoney(t.estimated_value, t.currency)}
                        </div>
                        <div style={{ display: "flex", gap: 5, flexWrap: "wrap", alignItems: "center" }}>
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
                            <span style={{ fontSize: 10, fontWeight: 600, padding: "2px 6px", borderRadius: 999, background: "#E3F0FB", color: "#1D5FA8" }}>
                              ✓ чернетка
                            </span>
                          )}
                          {(urgent || overdue) && (
                            <span style={{ fontSize: 10, fontWeight: 600, padding: "2px 6px", borderRadius: 999, background: "#FBE4E4", color: "#B33" }}>
                              {overdue ? "дедлайн минув" : `${dLeft} дн. до дедлайну`}
                            </span>
                          )}
                        </div>
                        {team && viewMode === "personal" && (
                          <button
                            onClick={() => toggleShareWithTeam(item)}
                            style={{ marginTop: 8, fontSize: 10.5, color: GREEN, background: "none", border: "none", cursor: "pointer", padding: 0 }}
                          >
                            → Поділитись з командою
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
