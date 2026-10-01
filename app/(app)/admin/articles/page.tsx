"use client";

/**
 * app/(app)/admin/articles/page.tsx
 *
 * Ручне схвалення чернеток статей (scripts/generate-articles.ts) —
 * запит користувача 2026-09-20: "щоб мені прийшло повідомлення і я
 * заходив та передивлявся, потім дав апрув чи постити чи ні кліком".
 * Ніщо не публікується автоматично — тільки через кнопку тут.
 */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import ArticleBody, { articlePreviewText } from "@/app/ArticleBody";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";
const RED = "#991B1B";

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  draft: { label: "На перевірці", color: "#B36B00" },
  published: { label: "Опубліковано", color: GREEN },
  rejected: { label: "Відхилено", color: RED },
};

const GENERATOR_LABELS: Record<string, string> = {
  weekly_digest: "Тижневий огляд",
  risk_investigation: "Ризик-розслідування",
  bankrupt_winners: "Банкрути-переможці",
  buyer_spotlight: "Замовник під лупою",
};

type Article = {
  id: string;
  kind: string;
  slug: string;
  title: string;
  excerpt: string | null;
  content: string;
  status: string;
  generator: string | null;
  generated_at: string;
  published_at: string | null;
};

export default function AdminArticlesPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [articles, setArticles] = useState<Article[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<"draft" | "all">("draft");
  const [deleteConfirming, setDeleteConfirming] = useState<string | null>(null);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load() {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      router.replace("/login");
      return;
    }
    setToken(session.access_token);
    const res = await fetch("/api/admin/articles", { headers: { Authorization: `Bearer ${session.access_token}` } });
    if (res.status === 401 || res.status === 403) {
      setDenied(true);
      setLoading(false);
      return;
    }
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      setLoadError(errBody.error ?? `Помилка завантаження (${res.status})`);
      setLoading(false);
      return;
    }
    const body = await res.json();
    setArticles(body.articles ?? []);
    setLoading(false);
  }

  async function act(id: string, action: "approve" | "reject") {
    if (!token) return;
    setBusy(id);
    const res = await fetch(`/api/admin/articles/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ action }),
    });
    if (res.ok) await load();
    setBusy(null);
  }

  async function remove(id: string) {
    if (!token) return;
    setBusy(id);
    const res = await fetch(`/api/admin/articles/${id}`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) await load();
    setBusy(null);
    setDeleteConfirming(null);
  }

  if (loading) return <div style={{ maxWidth: 900, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Завантаження...</div>;
  if (denied) return <div style={{ maxWidth: 900, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Ця сторінка лише для адміністратора.</div>;
  if (loadError)
    return (
      <div style={{ maxWidth: 900, margin: "0 auto", padding: "60px 32px" }}>
        <div style={{ color: RED, fontSize: 15 }}>Не вдалось завантажити чернетки: {loadError}</div>
      </div>
    );

  const shown = filter === "draft" ? articles.filter((a) => a.status === "draft") : articles;

  return (
    <div style={{ maxWidth: 900, margin: "0 auto", padding: "60px 32px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
        <h1 style={{ fontSize: 24, fontWeight: 600 }}>Статейник — чернетки на перевірку</h1>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={() => setFilter("draft")}
            style={{
              background: filter === "draft" ? GREEN : "white",
              color: filter === "draft" ? "white" : "#1C1B1A",
              border: `1px solid ${filter === "draft" ? GREEN : LINE}`,
              borderRadius: 8,
              padding: "6px 14px",
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            На перевірці ({articles.filter((a) => a.status === "draft").length})
          </button>
          <button
            onClick={() => setFilter("all")}
            style={{
              background: filter === "all" ? GREEN : "white",
              color: filter === "all" ? "white" : "#1C1B1A",
              border: `1px solid ${filter === "all" ? GREEN : LINE}`,
              borderRadius: 8,
              padding: "6px 14px",
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            Усі ({articles.length})
          </button>
        </div>
      </div>

      {shown.length === 0 && <div style={{ color: MUTED, fontSize: 14 }}>Нема чернеток на перевірці. Запусти `npm run generate-articles`.</div>}

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {shown.map((a) => {
          const statusInfo = STATUS_LABELS[a.status] ?? { label: a.status, color: MUTED };
          const isOpen = expanded === a.id;
          return (
            <div key={a.id} style={{ border: `1px solid ${LINE}`, borderRadius: 10, overflow: "hidden" }}>
              <div
                onClick={() => setExpanded(isOpen ? null : a.id)}
                style={{ padding: "16px 20px", cursor: "pointer", display: "flex", justifyContent: "space-between", gap: 16, alignItems: "flex-start" }}
              >
                <div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 4 }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: statusInfo.color, textTransform: "uppercase", letterSpacing: 1 }}>
                      {statusInfo.label}
                    </span>
                    <span style={{ fontSize: 11, color: MUTED }}>
                      · {a.kind === "news" ? "новина" : "стаття"} · {GENERATOR_LABELS[a.generator ?? ""] ?? a.generator ?? "—"}
                    </span>
                  </div>
                  <div style={{ fontWeight: 500, fontSize: 15 }}>{a.title}</div>
                  {!isOpen && <div style={{ color: MUTED, fontSize: 13, marginTop: 4 }}>{articlePreviewText(a.content)}</div>}
                  <div style={{ color: MUTED, fontSize: 11.5, marginTop: 6 }}>{new Date(a.generated_at).toLocaleString("uk-UA")}</div>
                </div>
                <span style={{ color: MUTED, flexShrink: 0 }}>{isOpen ? "▲" : "▼"}</span>
              </div>

              {isOpen && (
                <div style={{ padding: "0 20px 20px" }}>
                  <div style={{ background: GRAY_BG, borderRadius: 10, padding: 20, fontSize: 14 }}>
                    {a.excerpt && <div style={{ color: MUTED, fontStyle: "italic", marginBottom: 12 }}>{a.excerpt}</div>}
                    <ArticleBody content={a.content} />
                  </div>
                  <div style={{ display: "flex", gap: 10, marginTop: 14, alignItems: "center" }}>
                    {a.status === "draft" && (
                      <>
                        <button
                          onClick={() => act(a.id, "approve")}
                          disabled={busy === a.id}
                          style={{
                            background: GREEN,
                            color: "white",
                            border: "none",
                            padding: "9px 20px",
                            borderRadius: 8,
                            fontSize: 13.5,
                            fontWeight: 500,
                            cursor: busy === a.id ? "default" : "pointer",
                          }}
                        >
                          {busy === a.id ? "..." : "✓ Опублікувати"}
                        </button>
                        <button
                          onClick={() => act(a.id, "reject")}
                          disabled={busy === a.id}
                          style={{
                            background: "white",
                            color: RED,
                            border: `1px solid ${RED}`,
                            padding: "9px 20px",
                            borderRadius: 8,
                            fontSize: 13.5,
                            cursor: busy === a.id ? "default" : "pointer",
                          }}
                        >
                          Відхилити
                        </button>
                      </>
                    )}
                    {/* Видалення — для будь-якого статусу, не лише чернетки
                        (2026-10-02, запит користувача: вже ОПУБЛІКОВАНУ
                        майже-дублюючу статтю теж треба було прибрати, а
                        кнопки для цього не було взагалі). Справжній DELETE
                        рядка (не status), щоб наступна перевірка на дублі
                        порівнювала з попередньою, не вже прибраною, статтею. */}
                    {deleteConfirming === a.id ? (
                      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <span style={{ fontSize: 12.5, color: MUTED }}>Видалити назавжди?</span>
                        <button
                          onClick={() => remove(a.id)}
                          disabled={busy === a.id}
                          style={{ background: RED, color: "white", border: "none", padding: "7px 14px", borderRadius: 8, fontSize: 12.5, fontWeight: 500, cursor: "pointer" }}
                        >
                          {busy === a.id ? "..." : "Так, видалити"}
                        </button>
                        <button
                          onClick={() => setDeleteConfirming(null)}
                          style={{ background: "white", color: "#1C1B1A", border: `1px solid ${LINE}`, padding: "7px 14px", borderRadius: 8, fontSize: 12.5, cursor: "pointer" }}
                        >
                          Передумав
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setDeleteConfirming(a.id)}
                        style={{ background: "none", color: MUTED, border: "none", padding: "9px 4px", fontSize: 13, cursor: "pointer" }}
                      >
                        🗑 Видалити
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
