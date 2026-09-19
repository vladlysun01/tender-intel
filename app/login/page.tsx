"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";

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

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function handleGoogle() {
    setError(null);
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/dashboard` },
    });
    // supabase сам робить редірект на Google — далі виконання цього коду не триває
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);

    try {
      if (mode === "signup") {
        const { error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        setInfo("Перевір пошту — надіслали лист для підтвердження реєстрації.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.push("/dashboard");
      }
    } catch (err: any) {
      setError(err.message ?? "Щось пішло не так");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <div style={{ width: "100%", maxWidth: 380 }}>
        <div style={{ textAlign: "center", marginBottom: 32 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="" style={{ width: 56, height: 56, borderRadius: 12, objectFit: "cover", marginBottom: 12 }} />
          <div style={{ fontFamily: "'Fraunces', serif", fontWeight: 500, fontSize: 22, marginBottom: 6 }}>
            TenderIntel
          </div>
          <div style={{ color: MUTED, fontSize: 14 }}>
            {mode === "signin" ? "Увійти в акаунт" : "Створити акаунт"}
          </div>
        </div>

        <button
          onClick={handleGoogle}
          style={{
            width: "100%",
            padding: "12px 14px",
            borderRadius: 8,
            border: `1px solid ${LINE}`,
            background: "white",
            fontFamily: "'Inter', sans-serif",
            fontSize: 14,
            fontWeight: 500,
            color: INK,
            cursor: "pointer",
            marginBottom: 20,
          }}
        >
          Увійти через Google
        </button>

        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 20 }}>
          <div style={{ flex: 1, height: 1, background: LINE }} />
          <span style={{ color: MUTED, fontSize: 12 }}>або email</span>
          <div style={{ flex: 1, height: 1, background: LINE }} />
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <input
            type="email"
            required
            placeholder="you@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            style={inputStyle}
          />
          <input
            type="password"
            required
            minLength={6}
            placeholder="Пароль"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            style={inputStyle}
          />

          {error && <div style={{ color: "#B44", fontSize: 13 }}>{error}</div>}
          {info && <div style={{ color: GREEN, fontSize: 13 }}>{info}</div>}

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
            {loading ? "Зачекай..." : mode === "signin" ? "Увійти" : "Зареєструватись"}
          </button>
        </form>

        <div style={{ textAlign: "center", marginTop: 20, fontSize: 13, color: MUTED }}>
          {mode === "signin" ? (
            <>
              Ще нема акаунту?{" "}
              <button
                onClick={() => { setMode("signup"); setError(null); setInfo(null); }}
                style={{ color: GREEN, background: "none", border: "none", cursor: "pointer", fontSize: 13, padding: 0 }}
              >
                Зареєструватись
              </button>
            </>
          ) : (
            <>
              Вже є акаунт?{" "}
              <button
                onClick={() => { setMode("signin"); setError(null); setInfo(null); }}
                style={{ color: GREEN, background: "none", border: "none", cursor: "pointer", fontSize: 13, padding: 0 }}
              >
                Увійти
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
