"use client";

/**
 * app/update-password/page.tsx
 *
 * Куди веде посилання з листа /reset-password. Клієнт tender-intel
 * (lib/supabaseClient.ts) — конфіг за замовчуванням (detectSessionInUrl:
 * true, flowType: 'pkce', обидва — дефолт supabase-js v2), тому код у
 * "?code=..." з листа обмінюється на сесію АВТОМАТИЧНО при завантаженні
 * SDK — окремого exchangeCodeForSession() тут, на відміну від
 * TeacherPlan (де клієнт налаштований інакше), робити не треба. Просто
 * чекаємо подію PASSWORD_RECOVERY/SIGNED_IN, тоді показуємо форму.
 */

import { Suspense, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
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

export default function UpdatePasswordPage() {
  return (
    <Suspense fallback={null}>
      <UpdatePasswordForm />
    </Suspense>
  );
}

function UpdatePasswordForm() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [linkValid, setLinkValid] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    // Посилання з листа саме собою встановлює сесію через SDK (код
    // обмінюється автоматично, гонка з рендером — тому спершу перевіряємо
    // одразу, а якщо сесії ще нема, чекаємо 800мс і пробуємо ще раз, той
    // самий прийом, що вже є в dashboard/layout.tsx TeacherPlan).
    let cancelled = false;
    (async () => {
      let {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        await new Promise((r) => setTimeout(r, 800));
        ({
          data: { session },
        } = await supabase.auth.getSession());
      }
      if (cancelled) return;
      if (session) setLinkValid(true);
      else setError("Посилання недійсне або застаріле. Запроси нове відновлення паролю.");
      setChecking(false);
    })();

    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN") {
        setLinkValid(true);
        setChecking(false);
      }
    });
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (password.length < 6) {
      setError("Пароль має містити щонайменше 6 символів");
      return;
    }
    if (password !== confirmPassword) {
      setError("Паролі не збігаються");
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      setSuccess(true);
      setTimeout(() => router.push("/dashboard"), 1200);
    } catch (err: any) {
      setError(err.message ?? "Не вдалось змінити пароль");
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
          <div style={{ color: MUTED, fontSize: 14 }}>Новий пароль</div>
        </div>

        {checking ? (
          <div style={{ textAlign: "center", color: MUTED, fontSize: 14 }}>Перевіряємо посилання...</div>
        ) : success ? (
          <div style={{ textAlign: "center" }}>
            <div style={{ fontSize: 15, color: GREEN }}>✓ Пароль змінено, переносимо в кабінет...</div>
          </div>
        ) : !linkValid ? (
          <div style={{ textAlign: "center" }}>
            <div style={{ color: "#B44", fontSize: 13.5, marginBottom: 16 }}>{error}</div>
            <a href="/reset-password" style={{ color: GREEN, fontSize: 13.5, textDecoration: "none" }}>
              ← Запросити нове посилання
            </a>
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <input
              type="password"
              required
              minLength={6}
              placeholder="Новий пароль (щонайменше 6 символів)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={inputStyle}
            />
            <input
              type="password"
              required
              minLength={6}
              placeholder="Підтверди новий пароль"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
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
              {loading ? "Зберігаю..." : "Зберегти пароль"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
