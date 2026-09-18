"use client";

import { useState } from "react";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const WHITE = "#FFFFFF";

export default function EnterpriseLeadForm() {
  const [company, setCompany] = useState("");
  const [contact, setContact] = useState("");
  const [email, setEmail] = useState("");
  const [comment, setComment] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setStatus("sending");
    try {
      const res = await fetch("/api/api-leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyName: company, contactName: contact, email, comment, leadType: "enterprise" }),
      });
      if (!res.ok) throw new Error();
      setStatus("sent");
      setCompany("");
      setContact("");
      setEmail("");
      setComment("");
    } catch {
      setStatus("error");
    }
  }

  if (status === "sent") {
    return (
      <div style={{ textAlign: "center", padding: "12px 0" }}>
        <div style={{ fontFamily: "'Fraunces', serif", fontSize: 18, marginBottom: 6 }}>Дякуємо!</div>
        <div style={{ color: "#B9BDB8", fontSize: 13.5 }}>Зв'яжемось найближчим часом, щоб обговорити команду й підключення.</div>
      </div>
    );
  }

  return (
    <form onSubmit={submit}>
      <input
        required
        placeholder="Компанія"
        value={company}
        onChange={(e) => setCompany(e.target.value)}
        style={{ width: "100%", boxSizing: "border-box", padding: "11px 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.06)", color: WHITE, fontSize: 13.5, marginBottom: 10 }}
      />
      <input
        required
        placeholder="Контактна особа"
        value={contact}
        onChange={(e) => setContact(e.target.value)}
        style={{ width: "100%", boxSizing: "border-box", padding: "11px 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.06)", color: WHITE, fontSize: 13.5, marginBottom: 10 }}
      />
      <input
        required
        type="email"
        placeholder="Email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        style={{ width: "100%", boxSizing: "border-box", padding: "11px 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.06)", color: WHITE, fontSize: 13.5, marginBottom: 10 }}
      />
      <input
        placeholder="Скільки людей у команді? (необов'язково)"
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        style={{ width: "100%", boxSizing: "border-box", padding: "11px 14px", borderRadius: 10, border: "1px solid rgba(255,255,255,0.2)", background: "rgba(255,255,255,0.06)", color: WHITE, fontSize: 13.5, marginBottom: 14 }}
      />
      <button
        type="submit"
        disabled={status === "sending"}
        style={{
          width: "100%",
          padding: "12px",
          borderRadius: 100,
          background: GREEN,
          color: WHITE,
          border: "none",
          fontSize: 14,
          fontWeight: 700,
          cursor: status === "sending" ? "default" : "pointer",
          opacity: status === "sending" ? 0.7 : 1,
        }}
      >
        {status === "sending" ? "Надсилаю…" : "Залишити заявку"}
      </button>
      {status === "error" && <div style={{ color: "#F5A9A9", fontSize: 12.5, marginTop: 10 }}>Не вдалось надіслати, спробуй ще раз.</div>}
    </form>
  );
}
