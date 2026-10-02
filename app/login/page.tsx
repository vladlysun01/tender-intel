"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";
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

// Куди повертати людину після входу/реєстрації — запит користувача
// 2026-09-21: перехід із бейджа Chrome-розширення (сторінка компанії на
// prozorro.gov.ua) мав вести на реєстрацію, а ПІСЛЯ неї — одразу на те
// саме досьє, яке людина шукала, а не на загальний дашборд.
// Санітизуємо: приймаємо лише відносний шлях (починається з "/", не з
// "//") — інакше через ?redirect= можна було б підсунути редірект на
// чужий сайт (open redirect).
function sanitizeRedirect(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/desk";
  return raw;
}

// Реферальна програма: код прийшов з лендінгу (?ref=CODE → cookie ti_ref,
// app/page.tsx) — фіксуємо атрибуцію тут, у єдиній точці "SIGNED_IN",
// куди стікаються всі способи входу (Google, email). Fire-and-forget:
// атрибуція не має блокувати сам редірект у застосунок.
function attributeReferralIfAny(accessToken: string) {
  const match = document.cookie.match(/(?:^|; )ti_ref=([^;]+)/);
  if (!match) return;
  const refCode = decodeURIComponent(match[1]);
  fetch("/api/referrals/attribute", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ refCode }),
  }).catch(() => {});
}

// Грошова партнерська програма (lib/affiliates.ts) — окрема cookie
// (ti_aff, app/AffiliateCapture.tsx) від peer-реферальної (ti_ref) вище.
function attributeAffiliateIfAny(accessToken: string) {
  const match = document.cookie.match(/(?:^|; )ti_aff=([^;]+)/);
  if (!match) return;
  const affCode = decodeURIComponent(match[1]);
  fetch("/api/affiliates/attribute", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ affCode }),
  }).catch(() => {});
}

// useSearchParams() вимагає Suspense-межу (інакше next build падає з
// "should be wrapped in a suspense boundary") — сама форма винесена в
// LoginForm, а default-експорт лише огортає її.
export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = sanitizeRedirect(searchParams.get("redirect"));
  const [mode, setMode] = useState<"signin" | "signup">(searchParams.get("mode") === "signup" ? "signup" : "signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    // Вже залогінений (напр. відкрив цю ж посилання вдруге) — одразу на
    // ціль, без показу форми входу.
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) router.replace(redirectTo);
      else setCheckingSession(false);
    });
    // Ловимо момент, коли сесія з'являється (Google OAuth-редірект або
    // повернення з листа підтвердження email) — той самий редірект.
    // Тут же й трекінг "login_success" — одна точка ловить УСІ способи
    // входу (Google, пароль, підтвердження email), device підмішується
    // в lib/track.ts автоматично для кожної події.
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN") {
        track("login_success", { method: session?.user?.app_metadata?.provider ?? "unknown" });
        if (session?.access_token) {
          attributeReferralIfAny(session.access_token);
          attributeAffiliateIfAny(session.access_token);
        }
        router.replace(redirectTo);
      }
    });
    return () => sub.subscription.unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleGoogle() {
    setError(null);
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}${redirectTo}` },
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
        const { error } = await supabase.auth.signUp({
          email,
          password,
          // Лист підтвердження поверне саме на цю сторінку з тим самим
          // ?redirect= — onAuthStateChange вище підхопить нову сесію й
          // перекине далі автоматично.
          options: { emailRedirectTo: `${window.location.origin}/login?redirect=${encodeURIComponent(redirectTo)}` },
        });
        if (error) throw error;
        setInfo("Перевір пошту — надіслали лист для підтвердження реєстрації.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.push(redirectTo);
      }
    } catch (err: any) {
      setError(err.message ?? "Щось пішло не так");
    } finally {
      setLoading(false);
    }
  }

  if (checkingSession) return null;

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
          <div style={{ marginBottom: 14 }}>
            <Logo size="large" />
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

          {mode === "signin" && (
            <a href="/reset-password" style={{ color: MUTED, fontSize: 12.5, textDecoration: "none", alignSelf: "flex-end" }}>
              Забули пароль?
            </a>
          )}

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
