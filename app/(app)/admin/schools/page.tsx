"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

type School = {
  id: string;
  name: string;
  region: string | null;
  locality: string | null;
  street_address: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  alreadySent: boolean;
};

const DEFAULT_SUBJECT = "Пропозиція для {{school_name}} — TeacherPlan AI, календарні плани за 10 секунд";
const DEFAULT_BODY = `<p>Доброго дня, {{contact_name}}!</p>
<p>Пишу з TeacherPlan AI — сервісу, який генерує календарно-тематичні плани для вчителів відповідно до чинної програми МОН України за 10 секунд замість 4-6 годин ручної роботи.</p>
<p>Для закладів освіти є пакетний доступ на весь педколектив з оплатою рахунком на заклад (не карткою вчителя):</p>
<ul>
  <li>10 вчителів — від 4 500 ₴ на навчальний рік</li>
  <li>25 вчителів — від 9 900 ₴ на навчальний рік</li>
  <li>Необмежено — за домовленістю</li>
</ul>
<p>Детальніше й заявка без миттєвої оплати: <a href="https://www.teacher-plan-ai.site/dlya-shkil">teacher-plan-ai.site/dlya-shkil</a></p>
<p>Будемо раді відповісти на запитання й, за потреби, показати коротку демонстрацію на планерці методоб'єднання.</p>
<p>З повагою,<br/>TeacherPlan AI</p>`;

export default function AdminSchoolsPage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [loading, setLoading] = useState(true);

  const [schools, setSchools] = useState<School[]>([]);
  const [regions, setRegions] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const pageSize = 50;

  const [region, setRegion] = useState("");
  const [search, setSearch] = useState("");
  const [onlyNotSent, setOnlyNotSent] = useState(true);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [subject, setSubject] = useState(DEFAULT_SUBJECT);
  const [bodyHtml, setBodyHtml] = useState(DEFAULT_BODY);
  const [sending, setSending] = useState(false);
  const [sendResult, setSendResult] = useState<{ sentCount: number; failedCount: number } | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  const loadSchools = useCallback(
    async (authToken: string) => {
      const params = new URLSearchParams({ page: String(page), onlyNotSent: String(onlyNotSent) });
      if (region) params.set("region", region);
      if (search) params.set("search", search);
      const res = await fetch(`/api/admin/schools?${params}`, { headers: { Authorization: `Bearer ${authToken}` } });
      if (res.status === 401 || res.status === 403) {
        setDenied(true);
        setLoading(false);
        return;
      }
      const body = await res.json();
      setSchools(body.schools ?? []);
      setTotal(body.total ?? 0);
      setRegions(body.regions ?? []);
      setLoading(false);
    },
    [page, region, search, onlyNotSent]
  );

  useEffect(() => {
    (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        router.replace("/login");
        return;
      }
      setToken(session.access_token);
      await loadSchools(session.access_token);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, region, search, onlyNotSent]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllOnPage() {
    setSelected((prev) => {
      const next = new Set(prev);
      schools.forEach((s) => next.add(s.id));
      return next;
    });
  }

  function clearSelection() {
    setSelected(new Set());
  }

  async function sendBatch() {
    if (!token || selected.size === 0) return;
    setSending(true);
    setSendError(null);
    setSendResult(null);
    try {
      const res = await fetch("/api/admin/schools/send", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ buyerIds: Array.from(selected), subject, bodyHtml }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Помилка відправки");
      setSendResult({ sentCount: body.sentCount, failedCount: body.failedCount });
      clearSelection();
      await loadSchools(token);
    } catch (err: any) {
      setSendError(err.message);
    } finally {
      setSending(false);
    }
  }

  function exportCsv() {
    const header = "Назва,Регіон,Населений пункт,Адреса,Контактна особа,Email,Телефон\n";
    const rows = schools
      .map((s) =>
        [s.name, s.region, s.locality, s.street_address, s.contact_name, s.contact_email, s.contact_phone]
          .map((v) => `"${(v ?? "").replace(/"/g, '""')}"`)
          .join(",")
      )
      .join("\n");
    const blob = new Blob(["﻿" + header + rows], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shkoly-storinka-${page + 1}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (loading) {
    return <div style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Завантаження...</div>;
  }
  if (denied) {
    return <div style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Ця сторінка лише для адміністратора.</div>;
  }

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px" }}>
      <Link href="/admin" style={{ color: MUTED, fontSize: 13 }}>← Адмінка</Link>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, margin: "16px 0" }}>
        TenderIntel · холодний аутріч
      </div>
      <h1 style={{ fontSize: 32, fontWeight: 500, marginBottom: 8 }}>Школи — розсилка пропозиції TeacherPlan AI</h1>
      <p style={{ color: MUTED, fontSize: 14, marginBottom: 32 }}>
        Джерело контактів — офіційно опубліковані на Prozorro дані замовника (contactPoint). Лист надсилається
        вручну на обрану пачку — жодної автоматичної розсилки без огляду.
      </p>

      {/* Фільтри */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 20, alignItems: "center" }}>
        <input
          placeholder="Пошук за назвою…"
          value={search}
          onChange={(e) => {
            setPage(0);
            setSearch(e.target.value);
          }}
          style={{ padding: "8px 12px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 13.5, minWidth: 220 }}
        />
        <select
          value={region}
          onChange={(e) => {
            setPage(0);
            setRegion(e.target.value);
          }}
          style={{ padding: "8px 12px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 13.5 }}
        >
          <option value="">Усі регіони</option>
          {regions.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13.5, color: MUTED }}>
          <input
            type="checkbox"
            checked={onlyNotSent}
            onChange={(e) => {
              setPage(0);
              setOnlyNotSent(e.target.checked);
            }}
          />
          лише кому ще не надсилали
        </label>
        <div style={{ marginLeft: "auto", color: MUTED, fontSize: 13.5 }}>
          Знайдено: {total.toLocaleString("uk-UA")}
        </div>
      </div>

      {/* Таблиця */}
      <div style={{ display: "flex", gap: 10, marginBottom: 10 }}>
        <button onClick={selectAllOnPage} style={btnGhost}>Обрати всіх на сторінці</button>
        <button onClick={clearSelection} style={btnGhost}>Зняти вибір</button>
        <button onClick={exportCsv} style={btnGhost}>Експорт CSV (сторінка)</button>
        <div style={{ marginLeft: "auto", fontSize: 13.5, color: MUTED, alignSelf: "center" }}>
          Обрано: {selected.size}
        </div>
      </div>

      <div style={{ border: `1px solid ${LINE}`, borderRadius: 12, overflow: "hidden", marginBottom: 16 }}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
            <thead>
              <tr style={{ background: GRAY_BG, textAlign: "left" }}>
                <th style={th}></th>
                <th style={th}>Заклад</th>
                <th style={th}>Регіон</th>
                <th style={th}>Контактна особа</th>
                <th style={th}>Email</th>
                <th style={th}>Статус</th>
              </tr>
            </thead>
            <tbody>
              {schools.map((s) => (
                <tr key={s.id} style={{ borderTop: `1px solid ${LINE}` }}>
                  <td style={td}>
                    <input type="checkbox" checked={selected.has(s.id)} onChange={() => toggle(s.id)} />
                  </td>
                  <td style={{ ...td, maxWidth: 320 }}>{s.name}</td>
                  <td style={td}>{s.region ?? "—"}</td>
                  <td style={td}>{s.contact_name ?? "—"}</td>
                  <td style={td}>{s.contact_email}</td>
                  <td style={td}>
                    {s.alreadySent ? (
                      <span style={{ color: GREEN }}>вже надіслано</span>
                    ) : (
                      <span style={{ color: MUTED }}>—</span>
                    )}
                  </td>
                </tr>
              ))}
              {schools.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ ...td, textAlign: "center", color: MUTED, padding: 30 }}>
                    Нічого не знайдено за цими фільтрами.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Пагінація */}
      <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 40 }}>
        <button disabled={page === 0} onClick={() => setPage((p) => p - 1)} style={btnGhost}>← Назад</button>
        <span style={{ fontSize: 13, color: MUTED }}>
          Сторінка {page + 1} з {Math.max(1, Math.ceil(total / pageSize))}
        </span>
        <button disabled={(page + 1) * pageSize >= total} onClick={() => setPage((p) => p + 1)} style={btnGhost}>Далі →</button>
      </div>

      {/* Лист */}
      <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Текст листа
      </div>
      <div style={{ color: MUTED, fontSize: 12.5, marginBottom: 10 }}>
        Плейсхолдери <code>{"{{school_name}}"}</code> і <code>{"{{contact_name}}"}</code> підставляються окремо під кожного отримувача.
      </div>
      <input
        value={subject}
        onChange={(e) => setSubject(e.target.value)}
        style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14, marginBottom: 10 }}
      />
      <textarea
        value={bodyHtml}
        onChange={(e) => setBodyHtml(e.target.value)}
        rows={12}
        style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 13, fontFamily: "monospace", marginBottom: 16 }}
      />

      <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
        <button
          onClick={sendBatch}
          disabled={sending || selected.size === 0}
          style={{
            padding: "12px 24px",
            borderRadius: 8,
            background: selected.size === 0 ? GRAY_BG : GREEN,
            color: selected.size === 0 ? MUTED : "#fff",
            fontSize: 14,
            fontWeight: 500,
            cursor: sending || selected.size === 0 ? "default" : "pointer",
          }}
        >
          {sending ? "Надсилаю…" : `Відправити (${selected.size})`}
        </button>
        {sendResult && (
          <span style={{ color: GREEN, fontSize: 13.5 }}>
            Надіслано: {sendResult.sentCount}{sendResult.failedCount > 0 ? `, помилок: ${sendResult.failedCount}` : ""}
          </span>
        )}
        {sendError && <span style={{ color: "#B33", fontSize: 13.5 }}>{sendError}</span>}
      </div>
    </div>
  );
}

const btnGhost: React.CSSProperties = {
  padding: "8px 14px",
  borderRadius: 8,
  border: `1px solid ${LINE}`,
  background: "#fff",
  fontSize: 13,
  cursor: "pointer",
};
const th: React.CSSProperties = { padding: "10px 14px", fontWeight: 500, color: MUTED, fontSize: 12.5 };
const td: React.CSSProperties = { padding: "10px 14px" };
