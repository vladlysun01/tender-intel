"use client";

/**
 * app/(app)/admin/traffic/page.tsx
 *
 * ROADMAP-16: перший погляд на трафік лендінгу/pricing/новин — до цього
 * не було НІЧОГО (ні Google Analytics, ні свого), тож дані тут почнуть
 * накопичуватись лише з моменту деплою PageviewTracker.tsx (2026-09-26).
 * Дзеркало app/(app)/admin/funnel/page.tsx.
 */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

type TopItem = { key: string; count: number };
type Traffic = {
  days: number;
  totalPageviews: number;
  totalClicks: number;
  last24h: number;
  last7d: number;
  byPath: TopItem[];
  byReferrer: TopItem[];
  byUtmSource: TopItem[];
  byClickLabel: TopItem[];
};

function Bar({ label, count, max }: { label: string; count: number; max: number }) {
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 4 }}>
        <span style={{ fontFamily: "monospace" }}>{label}</span>
        <span style={{ fontWeight: 600 }}>{count}</span>
      </div>
      <div style={{ height: 5, background: LINE, borderRadius: 999, overflow: "hidden" }}>
        <div style={{ height: "100%", background: GREEN, width: `${Math.min(100, (count / max) * 100)}%` }} />
      </div>
    </div>
  );
}

function TopList({ title, items }: { title: string; items: TopItem[] }) {
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <div style={{ background: GRAY_BG, borderRadius: 12, padding: "18px 20px" }}>
      <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: MUTED, fontWeight: 600, marginBottom: 14 }}>{title}</div>
      {items.length === 0 && <div style={{ color: MUTED, fontSize: 13 }}>Ще немає даних.</div>}
      {items.map((i) => (
        <Bar key={i.key} label={i.key} count={i.count} max={max} />
      ))}
    </div>
  );
}

export default function AdminTrafficPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [data, setData] = useState<Traffic | null>(null);
  const [days, setDays] = useState(14);

  useEffect(() => {
    (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        router.replace("/login");
        return;
      }
      const res = await fetch(`/api/admin/traffic?days=${days}`, {
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (res.status === 401 || res.status === 403) {
        setDenied(true);
        setLoading(false);
        return;
      }
      const body = await res.json();
      setData(body);
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days]);

  if (loading) {
    return <div style={{ maxWidth: 1000, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Завантаження...</div>;
  }
  if (denied || !data) {
    return <div style={{ maxWidth: 1000, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Ця сторінка лише для адміністратора.</div>;
  }

  return (
    <div style={{ maxWidth: 1000, margin: "0 auto", padding: "60px 32px" }}>
      <Link href="/admin" style={{ color: MUTED, fontSize: 13 }}>← Адмінка</Link>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", margin: "16px 0 8px", flexWrap: "wrap", gap: 12 }}>
        <h1 style={{ fontSize: 28, fontWeight: 500 }}>Трафік лендінгу/pricing/новин</h1>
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
        Первинний трекінг публічних сторінок з'явився 2026-09-26 — до цієї дати даних нема, і на самому старті цифри будуть маленькими.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 14, marginBottom: 32 }}>
        <div style={{ background: GRAY_BG, borderRadius: 12, padding: "20px 22px" }}>
          <div style={{ fontWeight: 100, fontSize: 32 }}>{data.last24h}</div>
          <div style={{ color: MUTED, fontSize: 12.5, marginTop: 4 }}>переглядів за 24г</div>
        </div>
        <div style={{ background: GRAY_BG, borderRadius: 12, padding: "20px 22px" }}>
          <div style={{ fontWeight: 100, fontSize: 32 }}>{data.last7d}</div>
          <div style={{ color: MUTED, fontSize: 12.5, marginTop: 4 }}>переглядів за 7д</div>
        </div>
        <div style={{ background: GRAY_BG, borderRadius: 12, padding: "20px 22px" }}>
          <div style={{ fontWeight: 100, fontSize: 32 }}>{data.totalPageviews}</div>
          <div style={{ color: MUTED, fontSize: 12.5, marginTop: 4 }}>переглядів за {data.days}д</div>
        </div>
        <div style={{ background: GRAY_BG, borderRadius: 12, padding: "20px 22px" }}>
          <div style={{ fontWeight: 100, fontSize: 32 }}>{data.totalClicks}</div>
          <div style={{ color: MUTED, fontSize: 12.5, marginTop: 4 }}>кліків по CTA за {data.days}д</div>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>
        <TopList title="Сторінки" items={data.byPath} />
        <TopList title="Звідки прийшли (реферер)" items={data.byReferrer} />
        <TopList title="UTM-джерело (аутріч тощо)" items={data.byUtmSource} />
        <TopList title="Кліки по CTA" items={data.byClickLabel} />
      </div>
    </div>
  );
}
