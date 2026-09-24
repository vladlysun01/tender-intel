"use client";

/**
 * app/(app)/account/ReferralSection.tsx
 *
 * Реферальна програма (2026-09-24, перенесено з робочого референсу
 * TeacherPlan) — власне посилання + скільки друзів приєдналось.
 */

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

type ReferralData = { code: string; link: string; rewardDays: number; totalReferred: number; rewarded: number };

export default function ReferralSection() {
  const [data, setData] = useState<ReferralData | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    load();
  }, []);

  async function load() {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      setLoading(false);
      return;
    }
    const res = await fetch("/api/referrals/me", { headers: { Authorization: `Bearer ${session.access_token}` } });
    if (res.ok) setData(await res.json());
    setLoading(false);
  }

  async function copyLink() {
    if (!data) return;
    await navigator.clipboard.writeText(data.link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  if (loading || !data) return null;

  return (
    <div>
      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        🎁 Запроси колегу
      </div>
      <p style={{ color: MUTED, fontSize: 13.5, marginBottom: 16, lineHeight: 1.6 }}>
        Твій друг реєструється за посиланням — і ви обидва отримуєте по <b style={{ color: "#1C1B1A" }}>{data.rewardDays} днів Pro безкоштовно</b>{" "}
        після його першої оплати.
      </p>

      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <input
          readOnly
          value={data.link}
          onClick={(e) => (e.target as HTMLInputElement).select()}
          style={{
            flex: 1,
            padding: "10px 12px",
            border: `1px solid ${LINE}`,
            borderRadius: 8,
            fontSize: 13,
            fontFamily: "'Inter', sans-serif",
            background: GRAY_BG,
            color: "#1C1B1A",
          }}
        />
        <button
          onClick={copyLink}
          style={{
            background: copied ? GREEN : "white",
            color: copied ? "white" : "#1C1B1A",
            border: `1px solid ${copied ? GREEN : LINE}`,
            borderRadius: 8,
            padding: "10px 18px",
            fontSize: 13,
            fontWeight: 500,
            cursor: "pointer",
            whiteSpace: "nowrap",
          }}
        >
          {copied ? "Скопійовано ✓" : "Копіювати"}
        </button>
      </div>

      <div style={{ display: "flex", gap: 24 }}>
        <div>
          <div style={{ fontWeight: 100, fontSize: 28 }}>{data.totalReferred}</div>
          <div style={{ color: MUTED, fontSize: 12 }}>приєдналось за посиланням</div>
        </div>
        <div>
          <div style={{ fontWeight: 100, fontSize: 28 }}>{data.rewarded}</div>
          <div style={{ color: MUTED, fontSize: 12 }}>принесли нагороду (оплатили)</div>
        </div>
      </div>
    </div>
  );
}
