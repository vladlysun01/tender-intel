"use client";

/**
 * app/(app)/sales/account/SalesSearchCriteriaSection.tsx
 *
 * "Критерії пошуку" для Продажів + "мої сповіщення про продажі, які
 * підходять під категорію пошуку" (запит користувача 2026-09-25) — та
 * сама ідея, що вже є на тендерному боці (SearchCriteriaSection.tsx,
 * sale_search_criteria замість search_criteria), самостійна копія (не
 * рефакторинг — той самий принцип, що вже застосований для
 * TenderDetailPanel/SaleLotDetailPanel).
 *
 * Об'єднано з попереднім переглядом збігів в ОДНІЙ компоненті (а не
 * окремим блоком) — під кожним критерієм одразу видно свіжі лоти, що
 * йому відповідають, замість того щоб іти шукати їх окремо.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { SALE_CATEGORIES, saleCategoryLabel } from "@/lib/saleCategories";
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
  selling_method: string | null;
  region: string | null;
  min_value: number | null;
  max_value: number | null;
};

type MatchLot = { id: string; title: string; value_amount: number | null; currency: string | null; date_published: string | null };

const emptyForm = { label: "", selling_method: "", region: "", min_value: "", max_value: "", shareWithTeam: false };

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

export default function SalesSearchCriteriaSection({ currentUserId }: { currentUserId: string }) {
  const [items, setItems] = useState<Criterion[]>([]);
  const [matches, setMatches] = useState<Record<string, MatchLot[]>>({});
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
      .from("sale_search_criteria")
      .select("id, team_id, label, selling_method, region, min_value, max_value")
      .order("created_at", { ascending: false });
    const rows = (data ?? []) as Criterion[];
    setItems(rows);
    setLoading(false);

    // Свіжі лоти за кожним критерієм — той самий принцип, що SmartBlocks
    // на тендерному дашборді, лише простіше (без fit-score).
    const results = await Promise.all(
      rows.map(async (c) => {
        let query = supabase
          .from("sale_lots")
          .select("id, title, value_amount, currency, date_published")
          .order("date_published", { ascending: false, nullsFirst: false })
          .limit(4);
        if (c.selling_method) query = query.eq("sale_category", c.selling_method);
        if (c.region) query = query.eq("region", c.region);
        if (c.min_value) query = query.gte("value_amount", c.min_value);
        if (c.max_value) query = query.lte("value_amount", c.max_value);
        const { data: lots } = await query;
        return [c.id, (lots ?? []) as MatchLot[]] as const;
      })
    );
    setMatches(Object.fromEntries(results));
  }

  async function handleSave() {
    if (!form.label.trim()) {
      setError("Дай критерію коротку назву");
      return;
    }
    setSaving(true);
    setError(null);

    const { error: err } = await supabase.from("sale_search_criteria").insert({
      user_id: currentUserId,
      team_id: form.shareWithTeam && team ? team.id : null,
      label: form.label.trim(),
      selling_method: form.selling_method || null,
      region: form.region || null,
      min_value: form.min_value ? Number(form.min_value) : null,
      max_value: form.max_value ? Number(form.max_value) : null,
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
    await supabase.from("sale_search_criteria").delete().eq("id", id);
    setItems((prev) => prev.filter((c) => c.id !== id));
  }

  function describeCriterion(c: Criterion): string {
    const parts: string[] = [];
    if (c.selling_method) parts.push(saleCategoryLabel(c.selling_method));
    if (c.region) parts.push(c.region);
    if (c.min_value) parts.push(`від ${c.min_value.toLocaleString("uk-UA")} ₴`);
    if (c.max_value) parts.push(`до ${c.max_value.toLocaleString("uk-UA")} ₴`);
    return parts.length > 0 ? parts.join(" · ") : "Усі лоти без фільтрів";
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
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500 }}>
          Критерії пошуку {items.length > 0 ? `(${items.length})` : ""}
        </div>
        <button
          onClick={() => setFormOpen((v) => !v)}
          style={{ background: formOpen ? GRAY_BG : GREEN, color: formOpen ? MUTED : "white", border: "none", borderRadius: 8, padding: "8px 16px", fontSize: 13, fontWeight: 500, cursor: "pointer" }}
        >
          {formOpen ? "Скасувати" : "+ Новий критерій"}
        </button>
      </div>

      <p style={{ color: MUTED, fontSize: 13, marginTop: -8, marginBottom: 16 }}>
        Під кожним критерієм одразу видно свіжі лоти, що йому відповідають — без ручного пошуку щоразу.
      </p>

      {formOpen && (
        <div style={{ background: GRAY_BG, borderRadius: 12, padding: 20, marginBottom: 16, display: "flex", flexDirection: "column", gap: 12 }}>
          <input
            placeholder="Назва критерію (напр. «Оренда складів у Києві»)"
            value={form.label}
            onChange={(e) => setForm({ ...form, label: e.target.value })}
            style={inputStyle}
          />
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
            <select value={form.selling_method} onChange={(e) => setForm({ ...form, selling_method: e.target.value })} style={inputStyle}>
              <option value="">Усі категорії</option>
              {SALE_CATEGORIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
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
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 10 }}>
            <input type="number" placeholder="Мін. сума, ₴" value={form.min_value} onChange={(e) => setForm({ ...form, min_value: e.target.value })} style={inputStyle} />
            <input type="number" placeholder="Макс. сума, ₴" value={form.max_value} onChange={(e) => setForm({ ...form, max_value: e.target.value })} style={inputStyle} />
          </div>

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
            style={{ alignSelf: "flex-start", background: GREEN, color: "white", border: "none", borderRadius: 8, padding: "9px 20px", fontSize: 13.5, fontWeight: 500, cursor: saving ? "default" : "pointer" }}
          >
            {saving ? "..." : "Зберегти критерій"}
          </button>
        </div>
      )}

      {loading ? (
        <div style={{ color: MUTED, fontSize: 14 }}>Завантаження...</div>
      ) : items.length === 0 ? (
        <div style={{ color: MUTED, fontSize: 14 }}>Ще нема жодного критерію — додай перший, щоб бачити свіжі лоти без ручного пошуку.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {items.map((c) => (
            <div key={c.id} style={{ border: `1px solid ${LINE}`, borderRadius: 10, padding: "14px 16px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }}>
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
                <button onClick={() => handleDelete(c.id)} style={{ background: "none", border: "none", color: MUTED, cursor: "pointer", fontSize: 13, flexShrink: 0 }}>
                  Видалити
                </button>
              </div>

              {(matches[c.id]?.length ?? 0) > 0 && (
                <div style={{ marginTop: 12, paddingTop: 12, borderTop: `1px dashed ${LINE}`, display: "flex", flexDirection: "column", gap: 6 }}>
                  {matches[c.id].map((l) => (
                    <Link key={l.id} href={`/sales/${l.id}`} style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 13, color: "#1C1B1A", textDecoration: "none" }}>
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.title}</span>
                      <span style={{ color: GREEN, fontWeight: 500, flexShrink: 0 }}>{formatMoney(l.value_amount, l.currency)}</span>
                    </Link>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
