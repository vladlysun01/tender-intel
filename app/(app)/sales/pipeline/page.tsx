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
  id: string; // saved_lots.id
  lot_id: string;
  status: string;
  team_id: string | null;
  sale_lots: {
    id: string;
    title: string;
    status: string | null; // статус лота на Prozorro.Продажі (active/complete/cancelled/unsuccessful тощо)
    selling_method: string | null;
    value_amount: number | null;
    currency: string | null;
    tender_period_end: string | null;
    region: string | null;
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

export default function SalesPipelinePage() {
  const [items, setItems] = useState<PipelineItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [dragOverColumn, setDragOverColumn] = useState<string | null>(null);
  const [team, setTeam] = useState<{ id: string; name: string } | null>(null);
  const [viewMode, setViewMode] = useState<"personal" | "team">("personal");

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

    const effectiveMode = activeTeam ? viewMode : "personal";

    let query = supabase
      .from("saved_lots")
      .select(
        "id, lot_id, status, team_id, sale_lots(id, title, status, selling_method, value_amount, currency, tender_period_end, region)"
      )
      .order("created_at", { ascending: false });

    query =
      effectiveMode === "team"
        ? query.eq("team_id", activeTeam!.id)
        : query.eq("user_id", user.id).is("team_id", null);

    const { data, error } = await query;

    if (error) {
      console.error("Помилка завантаження pipeline лотів:", error);
      setLoading(false);
      return;
    }

    setItems((data ?? []) as any as PipelineItem[]);
    setLoading(false);
  }, [viewMode]);

  useEffect(() => {
    track("sales_pipeline_view", { viewMode });
    load();
  }, [load]);

  async function toggleShareWithTeam(item: PipelineItem) {
    if (!team) return;
    const newTeamId = item.team_id ? null : team.id;
    const { error } = await supabase.from("saved_lots").update({ team_id: newTeamId }).eq("id", item.id);
    if (error) {
      console.error("Не вдалось змінити спільний доступ:", error);
      return;
    }
    track(newTeamId ? "sales_pipeline_share_with_team" : "sales_pipeline_unshare_from_team", { lotId: item.lot_id });
    load();
  }

  async function moveToStatus(item: PipelineItem, status: string) {
    if (item.status === status) return;
    setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, status } : i)));
    track("sales_pipeline_status_change", { lotId: item.lot_id, from: item.status, to: status });
    const { error } = await supabase
      .from("saved_lots")
      .update({ status, status_updated_at: new Date().toISOString() })
      .eq("id", item.id);
    if (error) {
      console.error("Не вдалось оновити статус:", error);
      load();
    }
  }

  if (loading) {
    return <div style={{ maxWidth: 1300, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Завантаження...</div>;
  }

  return (
    <div style={{ maxWidth: 1300, margin: "0 auto", padding: "40px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 8 }}>
        Bid Pipeline · Prozorro.Продажі
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12, marginBottom: 24 }}>
        <h1 style={{ fontSize: 28, fontWeight: 500 }}>{viewMode === "team" && team ? team.name : "Мій конвеєр лотів"}</h1>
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
                {m === "personal" ? "Особисто" : "Команда"}
              </button>
            ))}
          </div>
        ) : (
          <Link href="/team" style={{ fontSize: 13.5, color: GREEN }}>+ Створити команду</Link>
        )}
      </div>

      {items.length > 0 && totalPipelineValue > 0 && (
        <div style={{ background: GRAY_BG, borderRadius: 14, padding: "20px 20px 8px", marginBottom: 28 }}>
          <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 4 }}>
            Вартість у роботі по стадіях
          </div>
          <div style={{ fontSize: 13, color: MUTED, marginBottom: 12 }}>
            Разом: {new Intl.NumberFormat("uk-UA").format(totalPipelineValue)} ₴ (лише лоти в UAH)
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
          Ще нема збережених лотів. Збережи лот на{" "}
          <Link href="/sales" style={{ color: GREEN }}>сторінці продажів</Link> — він з'явиться тут.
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
                    const l = item.sale_lots;
                    if (!l) return null;
                    const dLeft = daysUntil(l.tender_period_end);
                    const urgent = dLeft !== null && dLeft <= 3 && dLeft >= 0 && !CLOSED_PIPELINE_STATUSES.includes(item.status);
                    const overdue = dLeft !== null && dLeft < 0 && !CLOSED_PIPELINE_STATUSES.includes(item.status);
                    const isDead = DEAD_LOT_STATUSES.includes(l.status ?? "") && !CLOSED_PIPELINE_STATUSES.includes(item.status);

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
                            ⚠️ Лот {l.status === "cancelled" ? "скасовано" : "не відбувся"}
                          </div>
                        )}
                        <Link
                          href={`/sales/${l.id}`}
                          style={{ fontSize: 13, fontWeight: 500, color: "#1C1B1A", display: "block", marginBottom: 6, lineHeight: 1.35 }}
                        >
                          {l.title.length > 90 ? l.title.slice(0, 90) + "…" : l.title}
                        </Link>
                        <div style={{ fontSize: 11.5, color: MUTED, marginBottom: 6 }}>
                          {METHOD_LABELS[l.selling_method ?? ""] ?? l.selling_method ?? "—"} · {l.region ?? "—"}
                        </div>
                        <div style={{ fontSize: 11.5, color: GREEN, fontWeight: 600, marginBottom: 6 }}>
                          {formatMoney(l.value_amount, l.currency)}
                        </div>
                        {(urgent || overdue) && (
                          <span style={{ fontSize: 10, fontWeight: 600, padding: "2px 6px", borderRadius: 999, background: "#FBE4E4", color: "#B33" }}>
                            {overdue ? "дедлайн минув" : `${dLeft} дн. до дедлайну`}
                          </span>
                        )}
                        {team && viewMode === "personal" && (
                          <button
                            onClick={() => toggleShareWithTeam(item)}
                            style={{ marginTop: 8, fontSize: 10.5, color: GREEN, background: "none", border: "none", cursor: "pointer", padding: 0, display: "block" }}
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
