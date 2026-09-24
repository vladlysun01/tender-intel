"use client";

/**
 * app/reset-password/page.tsx
 *
 * "Забули пароль?" — цієї сторінки раніше не було ВЗАГАЛІ (аудит
 * 2026-09-24): усі 3 акаунти в базі зареєстровані через Google, тому
 * email/пароль-флоу ніколи не тестувався реальним користувачем. Хтось,
 * хто зареєструвався email+паролем і забув пароль, не мав жодного
 * способу повернутись в акаунт. Той самий підхід, що вже є в
 * TeacherPlan (app/(auth)/reset-password) — лист з посиланням на
 * /update-password, де вже вводиться новий пароль.
 */

import { useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import Logo from "../Logo";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const INK = "#1C1B1A";

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "12px 14px",
  border: `1px solid ${LINE}`,
  borderRadius: 8,
  fontFamily: "'Inter', sans-serif",
  fontSize: 14,
  color: INK,
  background: "white",
  boxSizing: "border-box",
};

export default function ResetPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/update-password`,
      });
      if (error) throw error;
      setSent(true);
    } catch (err: any) {
      setError(err.message ?? "Не вдалось надіслати лист");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: 24 }}>
      <div style={{ width: "100%", maxWidth: 380 }}>
        <div style={{ textAlign: "center", marginBottom: 32 }}>
          <div style={{ marginBottom: 14 }}>
            <Logo size="large" />
          </div>
          <div style={{ color: MUTED, fontSize: 14 }}>Відновлення паролю</div>
        </div>

        {sent ? (
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 15, marginBottom: 8 }}>
              ✓ Перевір пошту <b>{email}</b>
            </div>
            <div style={{ color: MUTED, fontSize: 13.5, marginBottom: 20 }}>
              Надіслали посилання для встановлення нового паролю.
            </div>
            <Link href="/login" style={{ color: GREEN, fontSize: 13.5, textDecoration: "none" }}>
              ← Повернутись до входу
            </Link>
          </div>
        ) : (
          <>
            <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <input
                type="email"
                required
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                style={inputStyle}
              />

              {error && <div style={{ color: "#B44", fontSize: 13 }}>{error}</div>}

              <button
                type="submit"
                disabled={loading}
                style={{
                  padding: "12px 14px",
                  borderRadius: 8,
                  border: "none",
                  background: GREEN,
                  color: "white",
                  fontFamily: "'Inter', sans-serif",
                  fontSize: 14,
                  fontWeight: 500,
                  cursor: loading ? "default" : "pointer",
                  opacity: loading ? 0.6 : 1,
                }}
              >
                {loading ? "Надсилаю..." : "Надіслати посилання"}
              </button>
            </form>

            <div style={{ textAlign: "center", marginTop: 20, fontSize: 13, color: MUTED }}>
              <Link href="/login" style={{ color: GREEN, textDecoration: "none" }}>
                ← Повернутись до входу
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
