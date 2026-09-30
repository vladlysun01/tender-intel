"use client";

/**
 * app/(app)/account/CalendarSection.tsx
 *
 * ROADMAP-18, ідея №3 (2026-09-30) — "Календар дедлайнів". Живе
 * ICS-посилання на власний Bid Pipeline (saved/preparing/reviewing) —
 * підписка один раз у Google/Apple Calendar, далі оновлюється сама.
 */

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

export default function CalendarSection() {
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    load();
  }, []);

  async function load() {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setLoading(false);
      return;
    }
    const { data } = await supabase.from("user_profiles").select("calendar_token").eq("id", user.id).maybeSingle();
    if (data?.calendar_token) setToken(data.calendar_token);
    setLoading(false);
  }

  if (loading || !token) return null;

  const link = `${window.location.origin}/api/calendar/${token}`;

  async function copyLink() {
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div>
      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        📅 Календар дедлайнів
      </div>
      <p style={{ color: MUTED, fontSize: 13.5, marginBottom: 16, lineHeight: 1.6 }}>
        Підпишись один раз — дедлайни подачі заявок з твого Bid Pipeline (тендери зі статусом "у роботі", крім уже
        поданих чи закритих) самі з'являться в календарі й далі оновлюються автоматично, без повторних дій.
      </p>

      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <input
          readOnly
          value={link}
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

      <div style={{ color: MUTED, fontSize: 12.5, lineHeight: 1.7 }}>
        <b>Google Calendar:</b> "Інші календарі" → "+" → "За URL-адресою" → встав посилання.
        <br />
        <b>Apple Calendar (Mac/iPhone):</b> "Файл" → "Нова підписка на календар" → встав посилання (на iPhone —
        Налаштування → Календар → Облікові записи → Додати обліковий запис → Інше → Додати підписаний календар).
      </div>
    </div>
  );
}
