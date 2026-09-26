"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

type TeamState = {
  team: { id: string; name: string; isOwner: boolean } | null;
  members: { userId: string; role: string; email: string | null; joinedAt: string }[];
  pendingInvites: { id: string; email: string; status: string; created_at: string }[];
  seatLimit?: number;
  seatsUsed?: number;
};

export default function TeamPage() {
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<TeamState | null>(null);
  const [loading, setLoading] = useState(true);
  const [newTeamName, setNewTeamName] = useState("");
  const [creating, setCreating] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteStatus, setInviteStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

  async function load() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    setToken(session.access_token);
    const res = await fetch("/api/team", { headers: { Authorization: `Bearer ${session.access_token}` } });
    const body = await res.json();
    setState(body);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function createTeam() {
    if (!token || !newTeamName.trim()) return;
    setCreating(true);
    setCreateError(null);
    const res = await fetch("/api/team", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: newTeamName }),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) {
      setNewTeamName("");
      await load();
    } else {
      setCreateError(body.error ?? "Не вдалось створити команду");
    }
    setCreating(false);
  }

  async function removeMember(userId: string) {
    if (!token) return;
    if (!confirm("Прибрати цього учасника з команди?")) return;
    const res = await fetch("/api/team", {
      method: "DELETE",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ type: "member", memberUserId: userId }),
    });
    if (res.ok) await load();
  }

  async function cancelInvite(inviteId: string) {
    if (!token) return;
    const res = await fetch("/api/team", {
      method: "DELETE",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ type: "invite", inviteId }),
    });
    if (res.ok) await load();
  }

  async function sendInvite(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setInviteStatus("sending");
    setInviteError(null);
    try {
      const res = await fetch("/api/team/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ email: inviteEmail }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Помилка");
      setInviteStatus("sent");
      setInviteEmail("");
      await load();
    } catch (err: any) {
      setInviteStatus("error");
      setInviteError(err.message);
    }
  }

  if (loading) return <div style={{ maxWidth: 700, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Завантаження...</div>;

  return (
    <div style={{ maxWidth: 700, margin: "0 auto", padding: "40px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 8 }}>
        Команда
      </div>

      {!state?.team ? (
        <>
          <h1 style={{ fontSize: 26, fontWeight: 500, marginBottom: 12 }}>Створити команду</h1>
          <p style={{ color: MUTED, fontSize: 14, marginBottom: 20 }}>
            Спільний Bid Pipeline — усі учасники бачать одні й ті самі тендери в конвеєрі, статуси й прогрес.
          </p>
          <div style={{ display: "flex", gap: 10 }}>
            <input
              placeholder="Назва команди"
              value={newTeamName}
              onChange={(e) => setNewTeamName(e.target.value)}
              style={{ flex: 1, padding: "10px 14px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14 }}
            />
            <button
              onClick={createTeam}
              disabled={creating || !newTeamName.trim()}
              style={{ padding: "10px 20px", borderRadius: 8, background: GREEN, color: "#fff", border: "none", fontSize: 14, fontWeight: 500 }}
            >
              {creating ? "…" : "Створити"}
            </button>
          </div>
          {createError && (
            <div style={{ color: "#B33", fontSize: 13, marginTop: 10 }}>
              {createError}
            </div>
          )}
        </>
      ) : (
        <>
          <h1 style={{ fontSize: 26, fontWeight: 500, marginBottom: 4 }}>{state.team.name}</h1>
          <p style={{ color: MUTED, fontSize: 13.5, marginBottom: 8 }}>
            {state.members.length} учасник{state.members.length === 1 ? "" : state.members.length < 5 ? "и" : "ів"}
          </p>
          {state.seatLimit != null && (
            <div style={{ marginBottom: 28 }}>
              <div style={{ fontSize: 12.5, color: MUTED, marginBottom: 6 }}>
                Використано {state.seatsUsed} з {state.seatLimit} місць{" "}
                {state.pendingInvites.length > 0 ? `(включно з ${state.pendingInvites.length} запрошенням, що очікує)` : ""}
              </div>
              <div style={{ height: 6, borderRadius: 100, background: GRAY_BG, overflow: "hidden" }}>
                <div
                  style={{
                    height: "100%",
                    width: `${Math.min(100, ((state.seatsUsed ?? 0) / state.seatLimit) * 100)}%`,
                    background: (state.seatsUsed ?? 0) >= state.seatLimit ? "#B33" : GREEN,
                    borderRadius: 100,
                  }}
                />
              </div>
            </div>
          )}

          <div style={{ marginBottom: 32 }}>
            <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
              Учасники
            </div>
            {state.members.map((m) => (
              <div key={m.userId} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "8px 0", borderBottom: `1px solid ${LINE}`, fontSize: 13.5 }}>
                <span>{m.email ?? m.userId}</span>
                <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span style={{ color: MUTED }}>{m.role === "owner" ? "власник" : "учасник"}</span>
                  {state.team!.isOwner && m.role !== "owner" && (
                    <button
                      onClick={() => removeMember(m.userId)}
                      title="Прибрати з команди"
                      style={{ background: "none", border: "none", color: MUTED, cursor: "pointer", fontSize: 12.5 }}
                    >
                      Прибрати
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>

          {state.team.isOwner && (
            <>
              <div style={{ marginBottom: 24 }}>
                <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
                  Запросити колегу
                </div>
                {state.seatLimit != null && (state.seatsUsed ?? 0) >= state.seatLimit ? (
                  <div style={{ background: GRAY_BG, borderRadius: 8, padding: "12px 16px", fontSize: 13.5, color: MUTED }}>
                    Досягнуто ліміту команди ({state.seatLimit} місць).{" "}
                    <a href="/pricing" style={{ color: GREEN, fontWeight: 500 }}>Перейти на Enterprise →</a>
                  </div>
                ) : (
                  <>
                    <form onSubmit={sendInvite} style={{ display: "flex", gap: 10 }}>
                      <input
                        type="email"
                        required
                        placeholder="email@example.com"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        style={{ flex: 1, padding: "10px 14px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14 }}
                      />
                      <button
                        type="submit"
                        disabled={inviteStatus === "sending"}
                        style={{ padding: "10px 20px", borderRadius: 8, background: GREEN, color: "#fff", border: "none", fontSize: 14, fontWeight: 500 }}
                      >
                        {inviteStatus === "sending" ? "…" : "Запросити"}
                      </button>
                    </form>
                    {inviteStatus === "sent" && <div style={{ color: GREEN, fontSize: 13, marginTop: 8 }}>Запрошення надіслано.</div>}
                    {inviteStatus === "error" && <div style={{ color: "#B33", fontSize: 13, marginTop: 8 }}>{inviteError}</div>}
                  </>
                )}
              </div>

              {state.pendingInvites.length > 0 && (
                <div>
                  <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: MUTED, fontWeight: 500, marginBottom: 12 }}>
                    Очікують підтвердження
                  </div>
                  {state.pendingInvites.map((inv) => (
                    <div key={inv.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: GRAY_BG, borderRadius: 8, padding: "8px 14px", fontSize: 13, marginBottom: 6, color: MUTED }}>
                      <span>{inv.email}</span>
                      <button
                        onClick={() => cancelInvite(inv.id)}
                        title="Скасувати запрошення"
                        style={{ background: "none", border: "none", color: MUTED, cursor: "pointer", fontSize: 12.5, textDecoration: "underline" }}
                      >
                        Скасувати
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
