"use client";

/**
 * app/(app)/account/DigestSection.tsx
 *
 * "Тижневий дайджест" — окремий блок у /account (за проханням
 * користувача 2026-09-19): власноруч зібрані тендери/лоти/компанії
 * (додаються кнопкою DigestButton з дашборду, сторінки лота, компаній),
 * згруповані по тижню додавання. Нотатка, позначка "важливе", вибір
 * слати чи ні в email-розсилку (scripts/send-weekly-digest-items.ts,
 * окремий тижневий GitHub Actions cron — той самий патерн, що
 * check-alerts.ts), і спільний доступ команді — той самий toggle
 * team_id/null, що в Pipeline (app/(app)/pipeline/page.tsx).
 *
 * entity_id посилається на 3 різні таблиці (tenders/sale_lots/companies)
 * — Supabase не вміє поліморфний join в одному запиті, тому тягнемо
 * digest_items окремо, а тайтли — трьома пакетними запитами по id.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

type DigestItem = {
  id: string;
  user_id: string;
  team_id: string | null;
  entity_type: "tender" | "sale_lot" | "company";
  entity_id: string;
  note: string | null;
  is_marked: boolean;
  send_email: boolean;
  week_start: string;
  created_at: string;
};

type EntityInfo = { title: string; href: string };

const ENTITY_LABEL: Record<DigestItem["entity_type"], string> = {
  tender: "Тендер",
  sale_lot: "Лот продажу",
  company: "Компанія",
};

function weekLabel(weekStart: string): string {
  const start = new Date(weekStart);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  const fmt = (d: Date) => d.toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit" });
  return `${fmt(start)} – ${fmt(end)}`;
}

export default function DigestSection({ currentUserId }: { currentUserId: string }) {
  const [items, setItems] = useState<DigestItem[]>([]);
  const [entityInfo, setEntityInfo] = useState<Record<string, EntityInfo>>({});
  const [loading, setLoading] = useState(true);
  const [team, setTeam] = useState<{ id: string; name: string } | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [collapsedWeeks, setCollapsedWeeks] = useState<Set<string>>(new Set());

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load() {
    setLoading(true);
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (session) {
      const teamRes = await fetch("/api/team", { headers: { Authorization: `Bearer ${session.access_token}` } });
      const teamBody = await teamRes.json();
      setTeam(teamBody.team ? { id: teamBody.team.id, name: teamBody.team.name } : null);
    }

    // RLS сама обмежує до "моє АБО моєї команди" — фільтр на клієнті не потрібен.
    const { data, error } = await supabase
      .from("digest_items")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Не вдалось завантажити дайджест:", error);
      setLoading(false);
      return;
    }

    const rows = (data ?? []) as DigestItem[];
    setItems(rows);
    setNoteDrafts(Object.fromEntries(rows.map((r) => [r.id, r.note ?? ""])));

    const idsByType: Record<DigestItem["entity_type"], string[]> = { tender: [], sale_lot: [], company: [] };
    for (const r of rows) idsByType[r.entity_type].push(r.entity_id);

    const info: Record<string, EntityInfo> = {};

    if (idsByType.tender.length > 0) {
      const { data: tenders } = await supabase.from("tenders").select("id, title").in("id", idsByType.tender);
      for (const t of tenders ?? []) info[`tender:${t.id}`] = { title: t.title, href: `/tenders/${t.id}` };
    }
    if (idsByType.sale_lot.length > 0) {
      const { data: lots } = await supabase.from("sale_lots").select("id, title").in("id", idsByType.sale_lot);
      for (const l of lots ?? []) info[`sale_lot:${l.id}`] = { title: l.title, href: `/sales/${l.id}` };
    }
    if (idsByType.company.length > 0) {
      const { data: companies } = await supabase.from("companies").select("id, name").in("id", idsByType.company);
      for (const c of companies ?? []) info[`company:${c.id}`] = { title: c.name, href: `/companies/${c.id}` };
    }
    setEntityInfo(info);
    setLoading(false);
  }

  async function updateItem(id: string, patch: Partial<DigestItem>) {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
    const { error } = await supabase.from("digest_items").update(patch).eq("id", id);
    if (error) {
      console.error("Не вдалось оновити пункт дайджесту:", error);
      load();
    }
  }

  async function removeItem(id: string) {
    setItems((prev) => prev.filter((it) => it.id !== id));
    const { error } = await supabase.from("digest_items").delete().eq("id", id);
    if (error) {
      console.error("Не вдалось видалити пункт дайджесту:", error);
      load();
    }
  }

  function toggleWeek(week: string) {
    setCollapsedWeeks((prev) => {
      const next = new Set(prev);
      if (next.has(week)) next.delete(week);
      else next.add(week);
      return next;
    });
  }

  if (loading) return null;
  if (items.length === 0) {
    return (
      <div>
        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
          📋 Тижневий дайджест
        </div>
        <div style={{ color: MUTED, fontSize: 14 }}>
          Ще порожньо. Натисни "📋 У дайджест" біля тендеру, лота чи компанії, щоб зібрати список на потім.
        </div>
      </div>
    );
  }

  const weeks = Array.from(new Set(items.map((i) => i.week_start))).sort((a, b) => (a < b ? 1 : -1));

  return (
    <div>
      {/* ⭐/👥/🗑 кнопки — 30x30 (запит користувача, 2026-10-01: "маленькі
          кнопки трішки промазують" на мобільному). Apple HIG рекомендує
          мінімум 44x44pt для дотику — на десктопі мишею 30px не проблема
          (сам користувач: "на декстопі залиш як було"), тож збільшуємо
          лише на мобільному медіа-запитом, не чіпаючи вигляд на десктопі. */}
      <style>{`
        @media (max-width: 640px) {
          .digest-action-btn { width: 40px !important; height: 40px !important; font-size: 16px !important; }
        }
      `}</style>
      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
        📋 Тижневий дайджест
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
        {weeks.map((week) => {
          const weekItems = items.filter((i) => i.week_start === week);
          const isCollapsed = collapsedWeeks.has(week);
          return (
            <div key={week}>
              <button
                onClick={() => toggleWeek(week)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  padding: 0,
                  marginBottom: 12,
                  fontWeight: 600,
                  fontSize: 14,
                  color: "#1C1B1A",
                }}
              >
                <span style={{ color: MUTED, fontSize: 12 }}>{isCollapsed ? "▶" : "▼"}</span>
                Тиждень {weekLabel(week)}
                <span style={{ color: MUTED, fontWeight: 400 }}>({weekItems.length})</span>
              </button>

              {!isCollapsed && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {weekItems.map((item) => {
                    const info = entityInfo[`${item.entity_type}:${item.entity_id}`];
                    const isOwner = item.user_id === currentUserId;
                    return (
                      <div key={item.id} style={{ background: GRAY_BG, borderRadius: 12, padding: "14px 18px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: 11, color: MUTED, textTransform: "uppercase", letterSpacing: 1, marginBottom: 3 }}>
                              {ENTITY_LABEL[item.entity_type]}
                              {item.team_id && " · 👥 спільне"}
                            </div>
                            {info ? (
                              <Link href={info.href} style={{ fontWeight: 500, color: "#1C1B1A", textDecoration: "none" }}>
                                {item.is_marked && "⭐ "}
                                {info.title}
                              </Link>
                            ) : (
                              <span style={{ color: MUTED, fontStyle: "italic" }}>Дані не знайдено (можливо, видалено)</span>
                            )}
                          </div>
                          <div style={{ display: "flex", gap: 8, alignItems: "center", flexShrink: 0 }}>
                            <button
                              className="digest-action-btn"
                              onClick={() => updateItem(item.id, { is_marked: !item.is_marked })}
                              title={item.is_marked ? "Прибрати позначку" : "Позначити важливим"}
                              style={{
                                background: "white",
                                border: `1px solid ${item.is_marked ? "#D4A017" : LINE}`,
                                borderRadius: 100,
                                width: 30,
                                height: 30,
                                cursor: "pointer",
                                fontSize: 14,
                              }}
                            >
                              {item.is_marked ? "⭐" : "☆"}
                            </button>
                            {isOwner && team && (
                              <button
                                className="digest-action-btn"
                                onClick={() => updateItem(item.id, { team_id: item.team_id ? null : team.id })}
                                title={item.team_id ? "Прибрати зі спільного доступу" : `Поділитись з командою "${team.name}"`}
                                style={{
                                  background: item.team_id ? "#EFF9F3" : "white",
                                  border: `1px solid ${item.team_id ? GREEN : LINE}`,
                                  color: item.team_id ? GREEN : "#1C1B1A",
                                  borderRadius: 100,
                                  width: 30,
                                  height: 30,
                                  cursor: "pointer",
                                  fontSize: 13,
                                }}
                              >
                                👥
                              </button>
                            )}
                            <button
                              className="digest-action-btn"
                              onClick={() => removeItem(item.id)}
                              title="Прибрати з дайджесту"
                              style={{
                                background: "white",
                                border: `1px solid ${LINE}`,
                                borderRadius: 100,
                                width: 30,
                                height: 30,
                                cursor: "pointer",
                                fontSize: 13,
                              }}
                            >
                              🗑
                            </button>
                          </div>
                        </div>

                        <textarea
                          value={noteDrafts[item.id] ?? ""}
                          onChange={(e) => setNoteDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))}
                          onBlur={() => {
                            if ((noteDrafts[item.id] ?? "") !== (item.note ?? "")) {
                              updateItem(item.id, { note: noteDrafts[item.id] || null });
                            }
                          }}
                          placeholder="Нотатка (необов'язково)…"
                          rows={1}
                          style={{
                            width: "100%",
                            boxSizing: "border-box",
                            marginTop: 10,
                            padding: "8px 12px",
                            border: `1px solid ${LINE}`,
                            borderRadius: 8,
                            fontFamily: "'Inter', sans-serif",
                            fontSize: 13,
                            resize: "vertical",
                          }}
                        />

                        <label style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 8, fontSize: 12.5, color: MUTED, cursor: "pointer" }}>
                          <input
                            type="checkbox"
                            checked={item.send_email}
                            onChange={(e) => updateItem(item.id, { send_email: e.target.checked })}
                          />
                          Включати в тижневий email-дайджест
                        </label>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
