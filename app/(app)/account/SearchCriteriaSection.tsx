"use client";

/**
 * app/(app)/account/SearchCriteriaSection.tsx
 *
 * "Критерії пошуку" — фаза 2 дашборду 2.0 (roadmap, 2026-09-24). Живить
 * розумні блоки на дашборді ("нові тендери за твоєю сферою", переторги/
 * плани за критеріями) — окремо від email_subscriptions (та таблиця —
 * старіша, анонімна email-розсилка за фільтром, не потребує акаунту).
 *
 * team_id null — особистий критерій; заданий — спільний з командою
 * (той самий toggle, що вже є в Pipeline/DigestSection).
 */

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { CPV_DIVISIONS, BUYER_TYPES } from "@/lib/cpvDivisions";
import { REGIONS } from "@/lib/regions";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";
const RED = "#991B1B";

type Criterion = {
  id: string;
  team_id: string | null;
  label: string;
  cpv_prefix: string | null;
  region: string | null;
  buyer_type: string | null;
  min_value: number | null;
  max_value: number | null;
  deadline_days: number | null;
  keywords: string | null;
};

const emptyForm = {
  label: "",
  cpv_prefix: "",
  region: "",
  buyer_type: "",
  min_value: "",
  max_value: "",
  deadline_days: "",
  keywords: "",
  shareWithTeam: false,
};

export default function SearchCriteriaSection({
  currentUserId,
  onCountChange,
}: {
  currentUserId: string;
  onCountChange?: (count: number) => void;
}) {
  const [items, setItems] = useState<Criterion[]>([]);
  const [team, setTeam] = useState<{ id: string; name: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

    const { data } = await supabase
      .from("search_criteria")
      .select("id, team_id, label, cpv_prefix, region, buyer_type, min_value, max_value, deadline_days, keywords")
      .order("created_at", { ascending: false });
    setItems(data ?? []);
    onCountChange?.((data ?? []).length);
    setLoading(false);
  }

  async function handleSave() {
    if (!form.label.trim()) {
      setError("Дай критерію коротку назву");
      return;
    }
    setSaving(true);
    setError(null);

    const { error: err } = await supabase.from("search_criteria").insert({
      user_id: currentUserId,
      team_id: form.shareWithTeam && team ? team.id : null,
      label: form.label.trim(),
      cpv_prefix: form.cpv_prefix || null,
      region: form.region.trim() || null,
      buyer_type: form.buyer_type || null,
      min_value: form.min_value ? Number(form.min_value) : null,
      max_value: form.max_value ? Number(form.max_value) : null,
      deadline_days: form.deadline_days ? Number(form.deadline_days) : null,
      keywords: form.keywords.trim() || null,
    });

    if (err) {
      setError(err.message);
      setSaving(false);
      return;
    }

    setForm(emptyForm);
    setFormOpen(false);
    setSaving(false);
    await load();
  }

  async function handleDelete(id: string) {
    await supabase.from("search_criteria").delete().eq("id", id);
    setItems((prev) => prev.filter((c) => c.id !== id));
  }

  function describeCriterion(c: Criterion): string {
    const parts: string[] = [];
    if (c.cpv_prefix) parts.push(CPV_DIVISIONS.find((d) => d.code === c.cpv_prefix)?.label ?? c.cpv_prefix);
    if (c.region) parts.push(c.region);
    if (c.buyer_type) parts.push(BUYER_TYPES.find((b) => b.value === c.buyer_type)?.label ?? c.buyer_type);
    if (c.min_value) parts.push(`від ${c.min_value.toLocaleString("uk-UA")} ₴`);
    if (c.max_value) parts.push(`до ${c.max_value.toLocaleString("uk-UA")} ₴`);
    if (c.deadline_days) parts.push(`дедлайн ≤ ${c.deadline_days} дн.`);
    if (c.keywords) parts.push(`"${c.keywords}"`);
    return parts.length > 0 ? parts.join(" · ") : "Без додаткових фільтрів";
  }

  const inputStyle: React.CSSProperties = {
    padding: "9px 12px",
    border: `1px solid ${LINE}`,
    borderRadius: 8,
    fontSize: 13.5,
    fontFamily: "'Inter', sans-serif",
    background: "white",
  };

  return (
    <div style={{ marginBottom: 48 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500 }}>
          Критерії пошуку {items.length > 0 ? `(${items.length})` : ""}
        </div>
        <button
          onClick={() => setFormOpen((v) => !v)}
          style={{
            background: formOpen ? GRAY_BG : GREEN,
            color: formOpen ? MUTED : "white",
            border: "none",
            borderRadius: 8,
            padding: "8px 16px",
            fontSize: 13,
            fontWeight: 500,
            cursor: "pointer",
          }}
        >
          {formOpen ? "Скасувати" : "+ Новий критерій"}
        </button>
      </div>

      <p style={{ color: MUTED, fontSize: 13, marginTop: -8, marginBottom: 16 }}>
        Живить блоки на дашборді — нові тендери, переторги й плани закупівель за твоєю сферою з'являються там
        автоматично, без ручного пошуку щоразу.
      </p>

      {formOpen && (
        <div style={{ background: GRAY_BG, borderRadius: 12, padding: 20, marginBottom: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <input
            placeholder="Назва критерію (напр. «Паливо для шкіл»)"
            value={form.label}
            onChange={(e) => setForm({ ...form, label: e.target.value })}
            style={inputStyle}
          />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
            <select value={form.cpv_prefix} onChange={(e) => setForm({ ...form, cpv_prefix: e.target.value })} style={inputStyle}>
              <option value="">Усі категорії</option>
              {CPV_DIVISIONS.map((d) => (
                <option key={d.code} value={d.code}>
                  {d.label}
                </option>
              ))}
            </select>
            <select value={form.region} onChange={(e) => setForm({ ...form, region: e.target.value })} style={inputStyle}>
              <option value="">Усі регіони</option>
              {REGIONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <select value={form.buyer_type} onChange={(e) => setForm({ ...form, buyer_type: e.target.value })} style={inputStyle}>
              <option value="">Будь-який замовник</option>
              {BUYER_TYPES.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
            <input
              type="number"
              placeholder="Мін. сума, ₴"
              value={form.min_value}
              onChange={(e) => setForm({ ...form, min_value: e.target.value })}
              style={inputStyle}
            />
            <input
              type="number"
              placeholder="Макс. сума, ₴"
              value={form.max_value}
              onChange={(e) => setForm({ ...form, max_value: e.target.value })}
              style={inputStyle}
            />
            <input
              type="number"
              placeholder="Дедлайн не пізніше N днів"
              value={form.deadline_days}
              onChange={(e) => setForm({ ...form, deadline_days: e.target.value })}
              style={inputStyle}
            />
          </div>
          <input
            placeholder="Ключові слова в назві тендеру (необов'язково)"
            value={form.keywords}
            onChange={(e) => setForm({ ...form, keywords: e.target.value })}
            style={inputStyle}
          />

          {team && (
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: MUTED, cursor: "pointer" }}>
              <input type="checkbox" checked={form.shareWithTeam} onChange={(e) => setForm({ ...form, shareWithTeam: e.target.checked })} />
              Спільний критерій команди «{team.name}» (бачать і редагують усі учасники)
            </label>
          )}

          {error && <div style={{ color: RED, fontSize: 13 }}>{error}</div>}

          <button
            onClick={handleSave}
            disabled={saving}
            style={{
              alignSelf: "flex-start",
              background: GREEN,
              color: "white",
              border: "none",
              borderRadius: 8,
              padding: "9px 20px",
              fontSize: 13.5,
              fontWeight: 500,
              cursor: saving ? "default" : "pointer",
            }}
          >
            {saving ? "..." : "Зберегти критерій"}
          </button>
        </div>
      )}

      {loading ? (
        <div style={{ color: MUTED, fontSize: 14 }}>Завантаження...</div>
      ) : items.length === 0 ? (
        <div style={{ color: MUTED, fontSize: 14 }}>Ще нема жодного критерію — додай перший, щоб дашборд почав показувати релевантні тендери сам.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {items.map((c) => (
            <div
              key={c.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 16,
                padding: "12px 16px",
                border: `1px solid ${LINE}`,
                borderRadius: 10,
              }}
            >
              <div>
                <div style={{ fontWeight: 500, fontSize: 14, display: "flex", alignItems: "center", gap: 8 }}>
                  {c.label}
                  {c.team_id && (
                    <span style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: GREEN, background: "#EAF3EE", padding: "2px 8px", borderRadius: 100 }}>
                      команда
                    </span>
                  )}
                </div>
                <div style={{ color: MUTED, fontSize: 12.5, marginTop: 2 }}>{describeCriterion(c)}</div>
              </div>
              <button
                onClick={() => handleDelete(c.id)}
                style={{ background: "none", border: "none", color: MUTED, cursor: "pointer", fontSize: 13, flexShrink: 0 }}
              >
                Видалити
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
