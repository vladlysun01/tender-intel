"use client";

import { useEffect, useState } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";

export default function TeamJoinPage() {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get("token");
  const [status, setStatus] = useState<"loading" | "ready" | "accepting" | "done" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      if (!token) {
        setStatus("error");
        setError("Відсутній токен запрошення.");
        return;
      }
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        router.replace(`/login?next=/team/join?token=${token}`);
        return;
      }
      setUserEmail(session.user.email ?? null);
      setStatus("ready");
    })();
  }, [token, router]);

  async function accept() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    setStatus("accepting");
    try {
      const res = await fetch("/api/team/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ token }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Помилка");
      setStatus("done");
      setTimeout(() => router.push("/pipeline"), 1500);
    } catch (err: any) {
      setStatus("error");
      setError(err.message);
    }
  }

  return (
    <div style={{ maxWidth: 480, margin: "0 auto", padding: "80px 32px", textAlign: "center" }}>
      {status === "loading" && <div style={{ color: MUTED }}>Завантаження...</div>}
      {status === "ready" && (
        <>
          <h1 style={{ fontSize: 22, fontWeight: 500, marginBottom: 12 }}>Приєднатись до команди?</h1>
          <p style={{ color: MUTED, fontSize: 14, marginBottom: 24 }}>Залогінений як {userEmail}.</p>
          <button
            onClick={accept}
            style={{ padding: "12px 28px", borderRadius: 100, background: GREEN, color: "#fff", border: "none", fontSize: 14.5, fontWeight: 600 }}
          >
            Приєднатись
          </button>
        </>
      )}
      {status === "accepting" && <div style={{ color: MUTED }}>Приєднуємось...</div>}
      {status === "done" && <div style={{ color: GREEN, fontWeight: 500 }}>Готово! Перекидаємо на конвеєр...</div>}
      {status === "error" && <div style={{ color: "#B33" }}>{error}</div>}
    </div>
  );
}
