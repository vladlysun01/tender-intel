"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

const STEP_LABELS: Record<string, string> = {
  dashboard_view: "Відкрили дашборд",
  generate_draft_click: "Натиснули «Чернетка заявки»",
  generate_draft_success: "Успішна чернетка",
  generate_draft_error: "Помилка чернетки",
  analyze_documents_click: "Натиснули «Аналіз документів»",
  analyze_documents_success: "Успішний аналіз",
  analyze_documents_error: "Помилка аналізу",
};

type Step = { event: string; uniqueUsers: number; anonymousEvents: number };

export default function AdminFunnelPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [steps, setSteps] = useState<Step[]>([]);
  const [recentErrors, setRecentErrors] = useState<{ event: string; createdAt: string; message: string | null }[]>([]);
  const [days, setDays] = useState(14);

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        router.replace("/login");
        return;
      }
      const res = await fetch(`/api/admin/funnel?days=${days}`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (res.status === 401 || res.status === 403) {
        setDenied(true);
        setLoading(false);
        return;
      }
      const body = await res.json();
      setSteps(body.steps ?? []);
      setRecentErrors(body.recentErrors ?? []);
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days]);

  if (loading) {
    return <div style={{ maxWidth: 900, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Завантаження...</div>;
  }
  if (denied) {
    return <div style={{ maxWidth: 900, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Ця сторінка лише для адміністратора.</div>;
  }

  const dashboardViews = steps.find((s) => s.event === "dashboard_view")?.uniqueUsers ?? 0;
  const maxUsers = Math.max(1, dashboardViews);

  return (
    <div style={{ maxWidth: 900, margin: "0 auto", padding: "60px 32px" }}>
      <Link href="/admin" style={{ color: MUTED, fontSize: 13 }}>← Адмінка</Link>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", margin: "16px 0 8px", flexWrap: "wrap", gap: 12 }}>
        <h1 style={{ fontSize: 28, fontWeight: 500 }}>Лійка активації</h1>
        <select
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          style={{ padding: "8px 12px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 13.5 }}
        >
          <option value={7}>7 днів</option>
          <option value={14}>14 днів</option>
          <option value={30}>30 днів</option>
          <option value={90}>90 днів</option>
        </select>
      </div>
      <p style={{ color: MUTED, fontSize: 13.5, marginBottom: 32 }}>
        Унікальні залогінені користувачі на кожному кроці. Трекінг з'явився 2026-09-17 — до цієї дати даних нема.
      </p>

      <div style={{ display: "flex", flexDirection: "column", gap: 12, marginBottom: 40 }}>
        {steps.map((s) => (
          <div key={s.event} style={{ background: GRAY_BG, borderRadius: 12, padding: "14px 18px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
              <span style={{ fontSize: 13.5, fontWeight: 500 }}>{STEP_LABELS[s.event] ?? s.event}</span>
              <span style={{ color: GREEN, fontWeight: 700, fontSize: 17 }}>{s.uniqueUsers}</span>
            </div>
            <div style={{ height: 6, background: "#E4E3DF", borderRadius: 999, overflow: "hidden" }}>
              <div style={{ height: "100%", background: GREEN, width: `${Math.min(100, (s.uniqueUsers / maxUsers) * 100)}%` }} />
            </div>
            {s.anonymousEvents > 0 && (
              <div style={{ color: MUTED, fontSize: 11.5, marginTop: 6 }}>+ {s.anonymousEvents} без сесії</div>
            )}
          </div>
        ))}
      </div>

      {recentErrors.length > 0 && (
        <div style={{ border: `1px solid #E8B4B4`, borderRadius: 12, padding: 18 }}>
          <h2 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>Останні помилки</h2>
          {recentErrors.map((e, i) => (
            <div key={i} style={{ fontSize: 12.5, borderTop: i > 0 ? `1px solid ${LINE}` : undefined, padding: "8px 0" }}>
              <span style={{ color: MUTED }}>{e.event}</span>{" "}
              <span style={{ color: "#B33" }}>{e.message ?? "(без тексту)"}</span>{" "}
              <span style={{ color: MUTED }}>· {new Date(e.createdAt).toLocaleString("uk-UA")}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
