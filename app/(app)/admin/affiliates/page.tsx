"use client";

/**
 * app/(app)/admin/affiliates/page.tsx
 *
 * Керування грошовою партнерською програмою (запит користувача
 * 2026-10-02: "знаходити посередників які будуть приводити клієнтів а я
 * буду платити їм"). Виплати йдуть вручну (банківський переказ раз на
 * місяць) — ця сторінка лише рахує, хто скільки винен, і дає посилання
 * для кожного партнера. Без самостійного порталу для партнерів поки —
 * передчасно будувати це до того, як з'явиться хоч кілька реальних
 * партнерів.
 */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";
const RED = "#991B1B";

type Affiliate = {
  id: string;
  name: string;
  code: string;
  link: string;
  contact_email: string | null;
  commission_pct: number;
  commission_months: number | null;
  active: boolean;
  notes: string | null;
  referredCount: number;
  pendingCommission: number;
  paidCommission: number;
};

function fmt(n: number): string {
  return new Intl.NumberFormat("uk-UA", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n) + " ₴";
}

export default function AdminAffiliatesPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [affiliates, setAffiliates] = useState<Affiliate[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pct, setPct] = useState("25");
  const [months, setMonths] = useState("");
  const [notes, setNotes] = useState("");
  const [addError, setAddError] = useState<string | null>(null);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      router.replace("/login");
      return;
    }
    setToken(session.access_token);
    const res = await fetch("/api/admin/affiliates", { headers: { Authorization: `Bearer ${session.access_token}` } });
    if (res.status === 401 || res.status === 403) {
      setDenied(true);
      setLoading(false);
      return;
    }
    const body = await res.json();
    setAffiliates(body.affiliates ?? []);
    setLoading(false);
  }

  async function addAffiliate() {
    if (!token || !name.trim()) return;
    setAddError(null);
    setBusy("add");
    const res = await fetch("/api/admin/affiliates", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        name: name.trim(),
        contactEmail: email.trim() || undefined,
        commissionPct: pct ? Number(pct) : 25,
        commissionMonths: months ? Number(months) : null,
        notes: notes.trim() || undefined,
      }),
    });
    const body = await res.json();
    setBusy(null);
    if (!res.ok) {
      setAddError(body.error ?? "Не вдалось додати партнера");
      return;
    }
    setName(""); setEmail(""); setPct("25"); setMonths(""); setNotes("");
    setShowAdd(false);
    await load();
  }

  async function toggleActive(a: Affiliate) {
    if (!token) return;
    setBusy(a.id);
    await fetch(`/api/admin/affiliates/${a.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ active: !a.active }),
    });
    await load();
    setBusy(null);
  }

  async function markPaid(a: Affiliate) {
    if (!token || a.pendingCommission <= 0) return;
    if (!confirm(`Позначити ${fmt(a.pendingCommission)} партнеру "${a.name}" як виплачені? (сама виплата — вручну, окремо)`)) return;
    setBusy(a.id);
    await fetch(`/api/admin/affiliates/${a.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action: "mark_paid" }),
    });
    await load();
    setBusy(null);
  }

  async function copyLink(link: string) {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      // ігноруємо — браузер міг заблокувати доступ до буфера
    }
  }

  if (loading) return <div style={{ maxWidth: 1000, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Завантаження...</div>;
  if (denied) return <div style={{ maxWidth: 1000, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Ця сторінка лише для адміністратора.</div>;

  const totalPending = affiliates.reduce((s, a) => s + a.pendingCommission, 0);
  const totalPaid = affiliates.reduce((s, a) => s + a.paidCommission, 0);

  return (
    <div style={{ maxWidth: 1000, margin: "0 auto", padding: "60px 32px" }}>
      <Link href="/admin" style={{ color: MUTED, fontSize: 13 }}>← Адмінка</Link>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "16px 0 8px" }}>
        <h1 style={{ fontSize: 24, fontWeight: 600 }}>Партнерська програма</h1>
        <button
          onClick={() => setShowAdd((v) => !v)}
          style={{ background: GREEN, color: "white", border: "none", padding: "9px 18px", borderRadius: 8, fontSize: 13.5, fontWeight: 500, cursor: "pointer" }}
        >
          {showAdd ? "Скасувати" : "+ Додати партнера"}
        </button>
      </div>
      <div style={{ color: MUTED, fontSize: 13.5, marginBottom: 24 }}>
        Винні зараз: <b style={{ color: "#1C1B1A" }}>{fmt(totalPending)}</b> · Вже виплачено: <b style={{ color: "#1C1B1A" }}>{fmt(totalPaid)}</b>
      </div>

      {showAdd && (
        <div style={{ background: GRAY_BG, borderRadius: 10, padding: 20, marginBottom: 24, display: "flex", flexDirection: "column", gap: 10 }}>
          <input placeholder="Назва (напр. 'Тендер Січ' або 'Дмитро Тонкий')" value={name} onChange={(e) => setName(e.target.value)}
            style={{ padding: "9px 12px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14 }} />
          <input placeholder="Email для зв'язку (необов'язково)" value={email} onChange={(e) => setEmail(e.target.value)}
            style={{ padding: "9px 12px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14 }} />
          <div style={{ display: "flex", gap: 10 }}>
            <input placeholder="% комісії (дефолт 25)" value={pct} onChange={(e) => setPct(e.target.value)} type="number"
              style={{ flex: 1, padding: "9px 12px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14 }} />
            <input placeholder="Місяців комісії (пусто = довічно)" value={months} onChange={(e) => setMonths(e.target.value)} type="number"
              style={{ flex: 1, padding: "9px 12px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14 }} />
          </div>
          <textarea placeholder="Нотатки (домовленості, контакти...)" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2}
            style={{ padding: "9px 12px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14, fontFamily: "inherit", resize: "vertical" }} />
          {addError && <div style={{ color: RED, fontSize: 13 }}>{addError}</div>}
          <button onClick={addAffiliate} disabled={busy === "add" || !name.trim()}
            style={{ alignSelf: "flex-start", background: GREEN, color: "white", border: "none", padding: "9px 20px", borderRadius: 8, fontSize: 13.5, fontWeight: 500, cursor: "pointer" }}>
            {busy === "add" ? "Додаю…" : "Додати"}
          </button>
        </div>
      )}

      {affiliates.length === 0 && !showAdd && (
        <div style={{ color: MUTED, fontSize: 14 }}>Ще нема жодного партнера — додай першого кнопкою вище.</div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {affiliates.map((a) => (
          <div key={a.id} style={{ border: `1px solid ${LINE}`, borderRadius: 10, padding: 18, opacity: a.active ? 1 : 0.5 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 15 }}>
                  {a.name} {!a.active && <span style={{ color: MUTED, fontWeight: 400, fontSize: 12 }}>(вимкнено)</span>}
                </div>
                <div style={{ color: MUTED, fontSize: 12.5, marginTop: 2 }}>
                  {a.commission_pct}% {a.commission_months ? `перші ${a.commission_months} міс.` : "довічно"} · приведено {a.referredCount}
                  {a.contact_email ? ` · ${a.contact_email}` : ""}
                </div>
                {a.notes && <div style={{ color: MUTED, fontSize: 12.5, marginTop: 4, fontStyle: "italic" }}>{a.notes}</div>}
              </div>
              <div style={{ textAlign: "right", flexShrink: 0 }}>
                <div style={{ fontSize: 15, fontWeight: 700, color: a.pendingCommission > 0 ? GREEN : MUTED }}>{fmt(a.pendingCommission)}</div>
                <div style={{ fontSize: 11.5, color: MUTED }}>винні зараз</div>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 14, alignItems: "center", flexWrap: "wrap" }}>
              <code style={{ background: GRAY_BG, padding: "6px 10px", borderRadius: 6, fontSize: 12, flex: 1, minWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {a.link}
              </code>
              <button onClick={() => copyLink(a.link)} style={{ background: "white", border: `1px solid ${LINE}`, borderRadius: 8, padding: "7px 12px", fontSize: 12.5, cursor: "pointer" }}>
                Копіювати лінк
              </button>
              <button onClick={() => markPaid(a)} disabled={busy === a.id || a.pendingCommission <= 0}
                style={{ background: a.pendingCommission > 0 ? GREEN : GRAY_BG, color: a.pendingCommission > 0 ? "white" : MUTED, border: "none", borderRadius: 8, padding: "7px 12px", fontSize: 12.5, cursor: a.pendingCommission > 0 ? "pointer" : "default" }}>
                Позначити виплаченим
              </button>
              <button onClick={() => toggleActive(a)} disabled={busy === a.id}
                style={{ background: "white", color: a.active ? RED : GREEN, border: `1px solid ${a.active ? RED : GREEN}`, borderRadius: 8, padding: "7px 12px", fontSize: 12.5, cursor: "pointer" }}>
                {a.active ? "Вимкнути" : "Увімкнути"}
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
