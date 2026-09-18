"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";
const PAGE_SIZE = 24;

type SaleLot = {
  id: string;
  title: string;
  selling_method: string | null;
  status: string | null;
  value_amount: number | null;
  currency: string | null;
  region: string | null;
  seller_name: string | null;
  tender_period_end: string | null;
};

// Реальних варіантів selling_method у Prozorro.Продажі виявилось значно
// більше за початкові 4 (legacySmallPrivatization-*, legacyCommercialSell-*,
// legacyRailwayCargo-*, legacySubsoil-* тощо — 14 різних на 2026-09-18) —
// статичний словник для КОЖНОГО їх не покривав і показував сирий ENUM
// прямо в картці лота. Розпізнаємо за підрядком (як і classify() для
// кольору), а не точним співпадінням ключа.
function methodLabel(m: string | null): string {
  if (!m) return "—";
  if (/privatization/i.test(m)) return "Приватизація";
  if (/landrental/i.test(m)) return "Оренда землі";
  if (/lease/i.test(m)) return "Оренда майна";
  if (/railwaycargo/i.test(m)) return "Залізничні вантажі";
  if (/subsoil/i.test(m)) return "Надра";
  if (/sell/i.test(m)) return "Продаж майна";
  // Запасний варіант для геть невідомого варіанту — краще розбитий на
  // слова префікс, ніж сирий "legacyFoo-english".
  return m.replace(/^legacy/i, "").replace(/-.*/, "").replace(/([a-z])([A-Z])/g, "$1 $2").trim() || m;
}

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

// Реальні значення статусу в базі — з підкресленням, не крапкою
// (active_tendering, не active.tendering — перевірено 2026-09-18).
const STATUS_LABELS: Record<string, string> = {
  active: "Активний",
  active_tendering: "Приймаються заявки",
  active_qualification: "Кваліфікація",
  active_awarded: "Очікує оскарження",
  active_auction: "Аукціон",
  complete: "Завершено",
  cancelled: "Скасовано",
  unsuccessful: "Не відбувся",
};

export default function SalesPage() {
  const [lots, setLots] = useState<SaleLot[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [region, setRegion] = useState("");
  const [method, setMethod] = useState("");
  const [regions, setRegions] = useState<string[]>([]);
  // Групуємо за людською назвою (methodLabel), а не показуємо 14 сирих
  // варіантів selling_method як окремі пункти — раніше випадаючий список
  // показував "Оренда майна" чотири рази поспіль (різні ENUM-значення з
  // однаковим лейблом), непояснювано для користувача. Один пункт =
  // одна назва = МАСИВ сирих значень під капотом, фільтр через .in().
  const [methodGroups, setMethodGroups] = useState<{ label: string; values: string[] }[]>([]);
  const [subEmail, setSubEmail] = useState("");
  const [subFrequency, setSubFrequency] = useState<"instant" | "weekly">("instant");
  const [subStatus, setSubStatus] = useState<"idle" | "saving" | "done" | "error">("idle");
  const [favorites, setFavorites] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    let query = supabase
      .from("sale_lots")
      .select("id, title, selling_method, status, value_amount, currency, region, seller_name, tender_period_end", { count: "exact" })
      .order("date_modified", { ascending: false })
      .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);

    if (search) query = query.ilike("title", `%${search}%`);
    if (region) query = query.eq("region", region);
    if (method) {
      const group = methodGroups.find((g) => g.label === method);
      if (group) query = query.in("selling_method", group.values);
    }

    const { data, count } = await query;
    setLots(data ?? []);
    setTotal(count ?? 0);
    setLoading(false);
  }, [page, search, region, method, methodGroups]);

  useEffect(() => {
    track("sales_view");
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    supabase
      .from("sale_lots")
      .select("region")
      .not("region", "is", null)
      .then(({ data }) => setRegions(Array.from(new Set((data ?? []).map((r) => r.region as string))).sort()));
    supabase.rpc("get_distinct_selling_methods").then(({ data }) => {
      const raw = (data ?? []).map((r: any) => r.selling_method as string);
      const byLabel = new Map<string, string[]>();
      for (const m of raw) {
        const label = methodLabel(m);
        byLabel.set(label, [...(byLabel.get(label) ?? []), m]);
      }
      setMethodGroups(
        [...byLabel.entries()].map(([label, values]) => ({ label, values })).sort((a, b) => a.label.localeCompare(b.label, "uk"))
      );
    });
  }, []);

  useEffect(() => {
    // Bid Pipeline для лотів — свій favorites-стан, як на /dashboard, окрема
    // таблиця saved_lots (lot_id → sale_lots, а не tender_id → tenders).
    supabase
      .from("saved_lots")
      .select("lot_id")
      .then(({ data }) => setFavorites((data ?? []).map((r: any) => r.lot_id)));
  }, []);

  async function toggleFavorite(lotId: string) {
    if (favorites.includes(lotId)) {
      setFavorites((prev) => prev.filter((id) => id !== lotId));
      await supabase.from("saved_lots").delete().eq("lot_id", lotId);
    } else {
      setFavorites((prev) => [...prev, lotId]);
      await supabase.from("saved_lots").insert({ lot_id: lotId });
    }
  }

  async function subscribe() {
    if (!subEmail || !subEmail.includes("@")) {
      setSubStatus("error");
      return;
    }
    setSubStatus("saving");
    const { error } = await supabase.from("sale_lot_subscriptions").insert({
      email: subEmail,
      selling_method: method || null,
      region: region || null,
      frequency: subFrequency,
    });
    setSubStatus(error ? "error" : "done");
  }

  return (
    <div style={{ maxWidth: 1200, margin: "0 auto", padding: "40px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 8 }}>
        Prozorro.Продажі
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ fontSize: 28, fontWeight: 500, marginBottom: 8 }}>Аукціони: приватизація, оренда, продаж майна</h1>
          <p style={{ color: MUTED, fontSize: 14, marginBottom: 28 }}>
            Окреме від тендерів джерело — продаж і оренда державного та комунального майна, землі, майна банкрутів.
          </p>
        </div>
        <div style={{ display: "flex", gap: 10, flexShrink: 0 }}>
          <Link
            href="/sales/pipeline"
            style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 18px", borderRadius: 100, border: `1px solid ${GREEN}`, color: GREEN, fontSize: 13.5, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}
          >
            📋 Мій конвеєр{favorites.length > 0 ? ` (${favorites.length})` : ""}
          </Link>
          <Link
            href="/sales/map"
            style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 18px", borderRadius: 100, border: `1px solid ${GREEN}`, color: GREEN, fontSize: 13.5, fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}
          >
            🗺 Карта лотів
          </Link>
        </div>
      </div>

      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 20 }}>
        {[
          { href: "/sales/companies", label: "Продавці" },
          { href: "/sales/radar", label: "Переторги" },
          { href: "/sales/trends", label: "Тренди" },
          { href: "/sales/calculator", label: "Калькулятор ROI" },
        ].map((l) => (
          <Link key={l.href} href={l.href} style={{ color: MUTED, fontSize: 13.5, textDecoration: "none" }}>
            {l.label} →
          </Link>
        ))}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 24 }}>
        <input
          placeholder="Пошук за назвою…"
          value={search}
          onChange={(e) => {
            setPage(0);
            setSearch(e.target.value);
          }}
          style={{ flex: "1 1 240px", padding: "10px 14px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14 }}
        />
        <select
          value={region}
          onChange={(e) => {
            setPage(0);
            setRegion(e.target.value);
          }}
          style={{ padding: "10px 14px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14 }}
        >
          <option value="">Усі регіони</option>
          {regions.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
        <select
          value={method}
          onChange={(e) => {
            setPage(0);
            setMethod(e.target.value);
          }}
          style={{ padding: "10px 14px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14 }}
        >
          <option value="">Усі типи</option>
          {methodGroups.map((g) => (
            <option key={g.label} value={g.label}>{g.label}</option>
          ))}
        </select>
      </div>

      {/* Підписка на алерти за поточними фільтрами — той самий патерн, що й на /dashboard */}
      <div
        style={{
          background: GRAY_BG,
          borderRadius: 12,
          padding: "24px 28px",
          marginBottom: 24,
          display: "flex",
          alignItems: "center",
          gap: 16,
          flexWrap: "wrap",
        }}
      >
        <div style={{ fontSize: 14 }}>Отримувати листом нові лоти за цими фільтрами:</div>
        <input
          type="email"
          placeholder="твій email"
          value={subEmail}
          onChange={(e) => setSubEmail(e.target.value)}
          style={{ flex: 1, minWidth: 220, padding: "10px 14px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14 }}
        />
        <select
          value={subFrequency}
          onChange={(e) => setSubFrequency(e.target.value as "instant" | "weekly")}
          style={{ padding: "10px 14px", borderRadius: 8, border: `1px solid ${LINE}`, fontSize: 14 }}
        >
          <option value="instant">Миттєво</option>
          <option value="weekly">Раз на тиждень</option>
        </select>
        <button
          onClick={subscribe}
          disabled={subStatus === "saving"}
          style={{ background: GREEN, color: "white", border: "none", padding: "10px 24px", borderRadius: 8, fontWeight: 500, fontSize: 14, cursor: "pointer" }}
        >
          {subStatus === "saving" ? "..." : "Підписатись"}
        </button>
        {subStatus === "done" && <span style={{ color: GREEN, fontSize: 14 }}>Готово, будемо надсилати!</span>}
        {subStatus === "error" && <span style={{ color: "#991B1B", fontSize: 14 }}>Перевір email і спробуй ще раз</span>}
      </div>

      <div style={{ color: MUTED, fontSize: 13, marginBottom: 16 }}>Знайдено: {total.toLocaleString("uk-UA")}</div>

      {loading ? (
        <div style={{ color: MUTED, padding: "40px 0" }}>Завантаження...</div>
      ) : lots.length === 0 ? (
        <div style={{ color: MUTED, padding: "40px 0" }}>Нічого не знайдено за цими фільтрами.</div>
      ) : (
        <div>
          {lots.map((lot) => (
            <Link
              key={lot.id}
              href={`/sales/${lot.id}`}
              className="row-collapse"
              style={{
                display: "grid",
                gridTemplateColumns: "32px 1fr 180px 160px",
                gap: 20,
                padding: "22px 0",
                alignItems: "center",
                borderBottom: `1px solid ${LINE}`,
                color: "#1C1B1A",
                textDecoration: "none",
              }}
            >
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  toggleFavorite(lot.id);
                }}
                style={{
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                  fontSize: 18,
                  color: favorites.includes(lot.id) ? "#D4A017" : LINE,
                  padding: 0,
                }}
                title="Додати в конвеєр"
              >
                ★
              </button>
              <div>
                <div style={{ fontSize: 11, color: GREEN, fontWeight: 600, marginBottom: 6, textTransform: "uppercase", letterSpacing: 0.3 }}>
                  {methodLabel(lot.selling_method)}
                </div>
                <div style={{ fontWeight: 500, fontSize: 16, marginBottom: 4 }}>
                  {lot.title.length > 100 ? lot.title.slice(0, 100) + "…" : lot.title}
                </div>
                <div style={{ color: MUTED, fontSize: 13 }}>{lot.region ?? "—"} · {lot.seller_name ?? "—"}</div>
              </div>
              <div style={{ fontWeight: 500 }}>{formatMoney(lot.value_amount, lot.currency)}</div>
              <div>
                <span
                  style={{
                    fontSize: 12,
                    padding: "4px 10px",
                    borderRadius: 100,
                    background: GRAY_BG,
                    color: "#1C1B1A",
                    fontWeight: 500,
                  }}
                >
                  {(lot.status && STATUS_LABELS[lot.status]) ?? lot.status ?? "—"}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}

      <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 28 }}>
        <button
          disabled={page === 0}
          onClick={() => setPage((p) => p - 1)}
          style={{ padding: "8px 16px", borderRadius: 8, border: `1px solid ${LINE}`, background: "#fff", fontSize: 13, opacity: page === 0 ? 0.4 : 1 }}
        >
          ← Назад
        </button>
        <span style={{ color: MUTED, fontSize: 13 }}>Сторінка {page + 1} з {Math.max(1, Math.ceil(total / PAGE_SIZE))}</span>
        <button
          disabled={(page + 1) * PAGE_SIZE >= total}
          onClick={() => setPage((p) => p + 1)}
          style={{ padding: "8px 16px", borderRadius: 8, border: `1px solid ${LINE}`, background: "#fff", fontSize: 13, opacity: (page + 1) * PAGE_SIZE >= total ? 0.4 : 1 }}
        >
          Далі →
        </button>
      </div>
    </div>
  );
}
