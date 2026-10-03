"use client";

import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import CompanyRiskSignals from "@/app/CompanyRiskSignals";
import CompanyEdrInfo from "@/app/CompanyEdrInfo";
import CompanyDebtInfo from "@/app/CompanyDebtInfo";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  AreaChart,
  Area,
  Cell,
  PieChart,
  Pie,
  Legend,
} from "recharts";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

// ROADMAP-19 (2026-10-03) — палітра донатів для нових віджетів нижче,
// окрема від GREEN (той зайнятий під "перемоги"), щоб новий блок
// відрізнявся на погляд від уже наявних графіків на цій сторінці.
const DONUT_COLORS = ["#1F7A4D", "#0E8FA6", "#D98E04", "#8E44AD", "#D6336C", "#4C6EF5", "#87877F", "#2F9E44"];

type DashboardWidgets = {
  buyers: { name: string; region: string | null; lot_count: number; budget: number }[];
  regions: { region: string; lot_count: number; budget: number }[];
  cpv_breakdown: { category: string; lot_count: number; budget: number }[];
  status_breakdown: { status_label: string; cnt: number }[];
  // ROADMAP-20/21/22 (2026-10-03)
  procedure_types: { procedure_type: string; lot_count: number; budget: number }[];
  complaints: { status: string; cnt: number }[];
  contracts: { status: string; cnt: number; amount: number }[];
};

// Prozorro-кодекс процедур → людський підпис (підтверджені значення з
// живого API: priceQuotation, aboveThreshold, closeFrameworkAgreementSelectionUA
// тощо). Невідомі коди показуємо як є — краще сире значення, ніж "Інше"
// без жодної зачіпки, що це насправді таке.
const PROCEDURE_TYPE_LABELS: Record<string, string> = {
  aboveThreshold: "Відкриті торги",
  aboveThresholdUA: "Відкриті торги",
  aboveThresholdEU: "Відкриті торги (EU)",
  belowThreshold: "Спрощена закупівля",
  priceQuotation: "Запит цінових пропозицій",
  competitiveDialogueUA: "Конкурентний діалог",
  competitiveDialogueEU: "Конкурентний діалог (EU)",
  closeFrameworkAgreementUA: "Рамкова угода",
  closeFrameworkAgreementSelectionUA: "Відбір за рамковою угодою",
  negotiation: "Переговорна процедура",
  "negotiation.quick": "Переговорна процедура (термінова)",
  esco: "Енергосервіс (ESCO)",
  reporting: "Звіт про укладений договір",
};

const COMPLAINT_STATUS_LABELS: Record<string, string> = {
  resolved: "Задоволено",
  declined: "Відхилено",
  invalid: "Залишено без розгляду",
  mistaken: "Відкликано",
  stopped: "Припинено",
  pending: "На розгляді",
  draft: "Чернетка",
  accepted: "Прийнято до розгляду",
  satisfied: "Задоволено",
};

const CONTRACT_STATUS_LABELS: Record<string, string> = {
  active: "Діє",
  pending: "Очікує",
  terminated: "Розірвано",
  cancelled: "Скасовано",
};

function formatMoneyShort(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}М ₴`;
  if (n >= 1_000) return `${Math.round(n / 1000)}К ₴`;
  return `${Math.round(n)} ₴`;
}

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

export default function CompanyDetail({ id: companyId }: { id: string }) {
  const [company, setCompany] = useState<any>(null);
  const [dossier, setDossier] = useState<any>(null);
  const [benchmark, setBenchmark] = useState<any>(null);
  const [risk, setRisk] = useState<any>(null);
  const [edr, setEdr] = useState<any>(null);
  const [debts, setDebts] = useState<any[]>([]);
  const [bids, setBids] = useState<any[]>([]);
  const [widgets, setWidgets] = useState<DashboardWidgets | null>(null);
  const [loading, setLoading] = useState(true);

  const [watchOpen, setWatchOpen] = useState(false);
  const [watchEmail, setWatchEmail] = useState("");
  const [watchFrequency, setWatchFrequency] = useState<"instant" | "weekly">("instant");
  const [watchStatus, setWatchStatus] = useState<"idle" | "saving" | "done" | "error" | "already">("idle");

  useEffect(() => {
    if (companyId) loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  // Перемоги по категоріях — топ-6, решта згорнута в "Інше", щоб
  // діаграма лишалась читабельною навіть у компаній з десятками категорій.
  const categoryChart = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of bids) {
      if (!b.is_winner) continue;
      const cat = b.tenders?.category ?? "Інше";
      counts.set(cat, (counts.get(cat) ?? 0) + 1);
    }
    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    const top = sorted.slice(0, 6).map(([name, wins]) => ({ name: name.length > 22 ? name.slice(0, 22) + "…" : name, wins }));
    const restWins = sorted.slice(6).reduce((s, [, w]) => s + w, 0);
    if (restWins > 0) top.push({ name: "Інше", wins: restWins });
    return top;
  }, [bids]);

  // Динаміка участі по місяцях (останні 12) — заявки й перемоги окремо.
  const timelineChart = useMemo(() => {
    const now = new Date();
    const months: { key: string; label: string; bids: number; wins: number }[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      months.push({ key: `${d.getFullYear()}-${d.getMonth()}`, label: d.toLocaleDateString("uk-UA", { month: "short", year: "2-digit" }), bids: 0, wins: 0 });
    }
    const byKey = new Map(months.map((m) => [m.key, m]));
    for (const b of bids) {
      const dateStr = b.date_submitted ?? b.tenders?.date_published;
      if (!dateStr) continue;
      const d = new Date(dateStr);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      const m = byKey.get(key);
      if (!m) continue;
      m.bids += 1;
      if (b.is_winner) m.wins += 1;
    }
    return months;
  }, [bids]);

  async function loadAll() {
    setLoading(true);

    const { data: companyData } = await supabase
      .from("companies")
      .select("id, name, edrpou, region, total_bids, total_wins")
      .eq("id", companyId)
      .single();
    setCompany(companyData);

    if (companyData?.edrpou) {
      supabase
        .from("edr_extract")
        .select("*")
        .eq("edrpou", companyData.edrpou)
        .maybeSingle()
        .then(({ data }) => setEdr(data));
      supabase
        .from("debtor_records")
        .select("id, vp_ordernum, vd_cat, org_name")
        .eq("edrpou", companyData.edrpou)
        .then(({ data }) => setDebts(data ?? []));
    }

    const { data: dossierData } = await supabase.rpc("get_company_analytics", { p_company_id: companyId });
    const dossierRow = dossierData?.[0] ?? null;
    setDossier(dossierRow);

    if (dossierRow?.top_category) {
      const { data: benchmarkData } = await supabase.rpc("get_category_benchmark", {
        p_category: dossierRow.top_category,
      });
      if (benchmarkData && benchmarkData[0]) setBenchmark(benchmarkData[0]);
    }

    const { data: riskData } = await supabase.rpc("get_company_risk_signals", { p_company_id: companyId });
    setRisk(riskData?.[0] ?? null);

    // ROADMAP-19 (2026-10-03, аналіз конкурента E-Tender) — замовники/
    // регіони/CPV-за-бюджетом/статуси одним запитом, одна RPC
    // (get_company_dashboard_widgets, міграція 20261003010000).
    const { data: widgetsData } = await supabase.rpc("get_company_dashboard_widgets", { p_company_id: companyId });
    setWidgets(widgetsData ?? null);

    const { data: bidsData } = await supabase
      .from("tender_bids")
      .select("bid_amount, is_winner, date_submitted, tenders(id, title, status, category, estimated_value, currency, date_published, buyers(name, region))")
      .eq("company_id", companyId)
      .order("date_submitted", { ascending: false, nullsFirst: false })
      .limit(200);
    setBids(bidsData ?? []);

    setLoading(false);
  }

  // ROADMAP-19 — експорт в Excel (CSV, UTF-8 BOM — щоб Excel на Windows
  // одразу коректно показав кирилицю, не питав кодування). З уже
  // завантажених bids, без додаткового запиту.
  function exportCsv() {
    const header = ["Тендер", "Замовник", "Регіон", "Сума заявки", "Переможець", "Дата подання"];
    const rows = bids.map((b: any) => [
      b.tenders?.title ?? "",
      b.tenders?.buyers?.name ?? "",
      b.tenders?.buyers?.region ?? "",
      b.bid_amount ?? "",
      b.is_winner ? "так" : "ні",
      b.date_submitted ? new Date(b.date_submitted).toLocaleDateString("uk-UA") : "",
    ]);
    const csv = [header, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\r\n");
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${company?.name ?? "company"}-dossier.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function submitWatch() {
    if (!watchEmail || !watchEmail.includes("@")) {
      setWatchStatus("error");
      return;
    }
    setWatchStatus("saving");
    const { error } = await supabase
      .from("company_watches")
      .insert({ company_id: companyId, email: watchEmail, frequency: watchFrequency });
    if (error) {
      setWatchStatus(error.code === "23505" ? "already" : "error");
      return;
    }
    setWatchStatus("done");
  }

  if (loading) {
    return (
      <div className="page-pad" style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px", color: MUTED }}>
        Завантаження...
      </div>
    );
  }

  if (!company) {
    return (
      <div className="page-pad" style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px", color: MUTED }}>
        Компанію не знайдено.
      </div>
    );
  }

  return (
    <div className="page-pad" style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px" }}>
      <Link href="/companies" style={{ color: GREEN, fontSize: 13, textDecoration: "none" }}>
        ← Назад до компаній
      </Link>

      <div style={{ marginTop: 20, marginBottom: 32 }}>
        <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
          TenderIntel · досьє компанії
        </div>
        <h1 style={{ fontSize: 28, fontWeight: 500, marginBottom: 8 }}>{company.name}</h1>
        <div style={{ color: MUTED, fontSize: 14, marginBottom: 16 }}>
          ЄДРПОУ {company.edrpou} · {company.region ?? "—"}
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <a
            href={`https://opendatabot.ua/c/${company.edrpou}`}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: "inline-block",
              padding: "10px 18px",
              border: `1px solid ${LINE}`,
              borderRadius: 100,
              color: GREEN,
              fontSize: 13,
              fontWeight: 500,
              textDecoration: "none",
            }}
          >
            Реєстраційні дані, борги, санкції (opendatabot) ↗
          </a>
          {/* Пряме посилання одразу на результат пошуку за ЄДРПОУ — формат
              підтверджено вручну (?searchQuery=), сервер сам туди достукатись
              не може (Cloudflare, 403 навіть на цей шлях), але для звичайного
              переходу браузером користувача це не має жодного значення. */}
          <a
            href={`https://drs.nsdc.gov.ua/subjects?searchQuery=${company.edrpou}`}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: "inline-block",
              padding: "10px 18px",
              border: `1px solid ${LINE}`,
              borderRadius: 100,
              color: GREEN,
              fontSize: 13,
              fontWeight: 500,
              textDecoration: "none",
            }}
          >
            Перевірити на санкції (реєстр РНБО) ↗
          </a>
          {/* Формат теж підтверджено вручну — court.opendatabot.ua/companies/{ЄДРПОУ},
              навіть простіше за санкції (не query-параметр, а частина шляху). */}
          <a
            href={`https://court.opendatabot.ua/companies/${company.edrpou}`}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: "inline-block",
              padding: "10px 18px",
              border: `1px solid ${LINE}`,
              borderRadius: 100,
              color: GREEN,
              fontSize: 13,
              fontWeight: 500,
              textDecoration: "none",
            }}
          >
            Судові справи (opendatabot) ↗
          </a>
          {watchStatus !== "done" && watchStatus !== "already" ? (
            <button
              onClick={() => setWatchOpen((v) => !v)}
              style={{
                padding: "10px 18px",
                border: `1px solid ${LINE}`,
                borderRadius: 100,
                background: "white",
                color: "#1C1B1A",
                fontSize: 13,
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              🔔 Стежити за компанією
            </button>
          ) : (
            <span
              style={{
                padding: "10px 18px",
                border: `1px solid ${GREEN}`,
                borderRadius: 100,
                background: "#EFF9F3",
                color: GREEN,
                fontSize: 13,
                fontWeight: 500,
              }}
            >
              🔔 Стежиш за цією компанією
            </span>
          )}
        </div>

        {watchOpen && watchStatus !== "done" && watchStatus !== "already" && (
          <div
            style={{
              background: GRAY_BG,
              borderRadius: 12,
              padding: "16px 20px",
              marginTop: 14,
              display: "flex",
              gap: 10,
              alignItems: "center",
              flexWrap: "wrap",
              maxWidth: 520,
            }}
          >
            <div style={{ fontSize: 13, color: MUTED, flexBasis: "100%" }}>
              Отримувати email, коли "{company.name}" зʼявляється учасником чи переможцем нового тендеру:
            </div>
            <input
              type="email"
              placeholder="твій email"
              value={watchEmail}
              onChange={(e) => setWatchEmail(e.target.value)}
              style={{
                flex: 1,
                minWidth: 200,
                padding: "10px 14px",
                border: `1px solid ${LINE}`,
                borderRadius: 8,
                fontFamily: "'Inter', sans-serif",
                fontSize: 14,
              }}
            />
            <select
              value={watchFrequency}
              onChange={(e) => setWatchFrequency(e.target.value as "instant" | "weekly")}
              style={{
                padding: "10px 14px",
                border: `1px solid ${LINE}`,
                borderRadius: 8,
                fontFamily: "'Inter', sans-serif",
                fontSize: 14,
                background: "white",
              }}
            >
              <option value="instant">Миттєво</option>
              <option value="weekly">Тижневий дайджест</option>
            </select>
            <button
              onClick={submitWatch}
              disabled={watchStatus === "saving"}
              style={{
                background: GREEN,
                color: "white",
                border: "none",
                padding: "10px 20px",
                borderRadius: 8,
                fontSize: 13,
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              {watchStatus === "saving" ? "..." : "Підтвердити"}
            </button>
            {watchStatus === "error" && (
              <span style={{ color: "#991B1B", fontSize: 13 }}>Перевір email і спробуй ще раз</span>
            )}
          </div>
        )}
      </div>

      {dossier && (
        <div style={{ background: GRAY_BG, borderRadius: 12, padding: "24px 28px", marginBottom: 32 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 24 }}>
            <div>
              <div style={{ fontWeight: 100, fontSize: 32 }}>{dossier.total_wins ?? company.total_wins}</div>
              <div style={{ color: MUTED, fontSize: 12 }}>перемог всього</div>
            </div>
            <div>
              <div style={{ fontWeight: 100, fontSize: 32 }}>{dossier.total_bids ?? company.total_bids}</div>
              <div style={{ color: MUTED, fontSize: 12 }}>заявок всього</div>
            </div>
            <div>
              <div style={{ fontWeight: 100, fontSize: 32 }}>
                {dossier.avg_discount_pct != null ? `${dossier.avg_discount_pct}%` : "—"}
              </div>
              <div style={{ color: MUTED, fontSize: 12 }}>типова знижка</div>
            </div>
            <div>
              <div style={{ fontWeight: 500, fontSize: 16 }}>{dossier.top_category ?? "—"}</div>
              <div style={{ color: MUTED, fontSize: 12 }}>топ-категорія</div>
            </div>
          </div>

          {benchmark && dossier.top_category && (
            <div style={{ marginTop: 24, paddingTop: 24, borderTop: `1px solid ${LINE}` }}>
              <div style={{ fontSize: 12, color: MUTED, marginBottom: 14 }}>
                Порівняння з середнім по категорії "{dossier.top_category}" ({benchmark.win_count} перемог всього, {benchmark.unique_winners} різних компаній)
              </div>
              <div className="row-collapse" style={{ display: "grid", gridTemplateColumns: "160px 1fr 1fr", gap: 16, alignItems: "center" }}>
                <div />
                <div style={{ fontSize: 12, color: MUTED, textTransform: "uppercase" }}>{company.name}</div>
                <div style={{ fontSize: 12, color: MUTED, textTransform: "uppercase" }}>Середнє по категорії</div>

                <div style={{ fontSize: 13, color: MUTED }}>Типова знижка</div>
                <div style={{ fontSize: 18, fontWeight: 500 }}>
                  {dossier.avg_discount_pct != null ? `${dossier.avg_discount_pct}%` : "—"}
                </div>
                <div style={{ fontSize: 18, fontWeight: 500, color: MUTED }}>
                  {benchmark.avg_discount_pct != null ? `${benchmark.avg_discount_pct}%` : "—"}
                </div>
              </div>
              <div style={{ marginTop: 14, fontSize: 12.5, color: MUTED }}>
                В середньому {benchmark.avg_bidders ?? "—"} учасників на тендер у цій категорії.
              </div>
            </div>
          )}
        </div>
      )}

      {/* Дані з відкритого ЄДР (edr_extract, scripts/sync-edr.ts) — керівник,
          засновники, бенефіціари, банкрутство/припинення. Прямі факти з
          реєстру, окремо від статистичних "ризик-сигналів" нижче. */}
      {edr && <CompanyEdrInfo edr={edr} />}
      <CompanyDebtInfo debts={debts} />

      {/* Тендерні ризик-сигнали — винесено в app/CompanyRiskSignals.tsx
          2026-09-20, бо той самий блок тепер живе ще й на сторінці
          списку компаній (companies/page.tsx), де його раніше не було. */}
      {risk && (
        <div style={{ marginBottom: 32 }}>
          <CompanyRiskSignals risk={risk} />
        </div>
      )}

      {bids.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20, marginBottom: 40 }}>
          <div style={{ background: GRAY_BG, borderRadius: 14, padding: "20px 20px 8px" }}>
            <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
              Перемоги по категоріях
            </div>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={categoryChart} layout="vertical" margin={{ left: 0, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={LINE} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: MUTED }} />
                <YAxis type="category" dataKey="name" width={130} tick={{ fontSize: 11, fill: MUTED }} />
                <Tooltip formatter={(v: number) => [`${v} перемог`, ""]} labelStyle={{ color: "#1C1B1A" }} />
                <Bar dataKey="wins" radius={[0, 6, 6, 0]}>
                  {categoryChart.map((_, i) => (
                    <Cell key={i} fill={GREEN} fillOpacity={1 - i * 0.1} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div style={{ background: GRAY_BG, borderRadius: 14, padding: "20px 20px 8px" }}>
            <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
              Активність за 12 місяців
            </div>
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={timelineChart} margin={{ left: -20, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={LINE} />
                <XAxis dataKey="label" tick={{ fontSize: 10.5, fill: MUTED }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: MUTED }} />
                <Tooltip labelStyle={{ color: "#1C1B1A" }} />
                <Area type="monotone" dataKey="bids" name="Заявки" stroke={MUTED} fill={MUTED} fillOpacity={0.15} strokeWidth={1.5} />
                <Area type="monotone" dataKey="wins" name="Перемоги" stroke={GREEN} fill={GREEN} fillOpacity={0.3} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* ROADMAP-19 (2026-10-03) — 4 нові віджети бізнес-аналітики за
          аналогією з BI-дашбордами E-Tender: замовники/регіони/CPV за
          БЮДЖЕТОМ (на відміну від "Перемоги по категоріях" вище — там
          лише кількість перемог)/статуси заявок. Статуси — ЧЕСНА
          апроксимація зі статусу тендеру + is_winner, не повний
          життєвий цикл заявки (ми не зберігаємо той рівень деталізації) —
          саме тому підпис нижче явно це проговорює. */}
      {/* Гейт не лише на bids.length — компанія могла подати скаргу на
          тендерну документацію, жодної заявки не подавши (знайдено живим
          тестом 2026-10-03: автор скарги з 0 bids ховав увесь блок,
          хоча скарги в неї є). */}
      {widgets && (bids.length > 0 || widgets.complaints.length > 0 || widgets.contracts.length > 0) && (
        <div style={{ marginBottom: 40 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
            <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500 }}>
              Бізнес-аналітика
            </div>
            <button
              onClick={exportCsv}
              style={{ background: "white", border: `1px solid ${LINE}`, borderRadius: 100, padding: "7px 16px", fontSize: 12.5, fontWeight: 500, color: "#1C1B1A", cursor: "pointer" }}
            >
              ⬇ Експорт в Excel (CSV)
            </button>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 20 }}>
            {widgets.buyers.length > 0 && (
              <div style={{ background: GRAY_BG, borderRadius: 14, padding: "20px 20px 8px" }}>
                <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
                  Замовники (за бюджетом)
                </div>
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={widgets.buyers.slice(0, 8).map((b) => ({ name: b.name.length > 20 ? b.name.slice(0, 20) + "…" : b.name, budget: b.budget }))} layout="vertical" margin={{ left: 0, right: 16 }}>
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke={LINE} />
                    <XAxis type="number" tickFormatter={formatMoneyShort} tick={{ fontSize: 10.5, fill: MUTED }} />
                    <YAxis type="category" dataKey="name" width={140} tick={{ fontSize: 11, fill: MUTED }} />
                    <Tooltip formatter={(v: number) => [formatMoneyShort(v), "бюджет"]} labelStyle={{ color: "#1C1B1A" }} />
                    <Bar dataKey="budget" radius={[0, 6, 6, 0]}>
                      {widgets.buyers.slice(0, 8).map((_, i) => (
                        <Cell key={i} fill={GREEN} fillOpacity={1 - i * 0.08} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}

            {widgets.regions.length > 0 && (
              <div style={{ background: GRAY_BG, borderRadius: 14, padding: "20px 20px 8px" }}>
                <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
                  Регіони (за бюджетом)
                </div>
                <ResponsiveContainer width="100%" height={240}>
                  <PieChart>
                    {/* До 25 областей одночасно (знайдено живим тестом
                        2026-10-03) розносило легенду на весь блок і
                        ховало сам донат — топ-6 + "Інше", той самий
                        принцип, що й categoryChart вище на сторінці. */}
                    <Pie
                      data={(() => {
                        const sorted = [...widgets.regions].sort((a, b) => b.budget - a.budget);
                        const top = sorted.slice(0, 6);
                        const restBudget = sorted.slice(6).reduce((s, r) => s + r.budget, 0);
                        if (restBudget > 0) top.push({ region: "Інше", lot_count: 0, budget: restBudget });
                        return top;
                      })()}
                      dataKey="budget"
                      nameKey="region"
                      cx="50%"
                      cy="50%"
                      innerRadius={50}
                      outerRadius={80}
                      paddingAngle={2}
                    >
                      {widgets.regions.slice(0, 7).map((_, i) => (
                        <Cell key={i} fill={DONUT_COLORS[i % DONUT_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v: number) => [formatMoneyShort(v), "бюджет"]} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}

            {widgets.cpv_breakdown.length > 0 && (
              <div style={{ background: GRAY_BG, borderRadius: 14, padding: "20px 20px 8px" }}>
                <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
                  Категорії (за бюджетом участі)
                </div>
                <ResponsiveContainer width="100%" height={240}>
                  <PieChart>
                    <Pie data={widgets.cpv_breakdown.slice(0, 8)} dataKey="budget" nameKey="category" cx="50%" cy="50%" innerRadius={50} outerRadius={80} paddingAngle={2}>
                      {widgets.cpv_breakdown.slice(0, 8).map((_, i) => (
                        <Cell key={i} fill={DONUT_COLORS[i % DONUT_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v: number) => [formatMoneyShort(v), "бюджет"]} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}

            {widgets.status_breakdown.length > 0 && (
              <div style={{ background: GRAY_BG, borderRadius: 14, padding: "20px 20px 8px" }}>
                <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 4 }}>
                  Статуси заявок
                </div>
                <div style={{ fontSize: 10.5, color: MUTED, marginBottom: 8 }}>
                  Наближено, за статусом тендеру — не повний життєвий цикл заявки
                </div>
                <ResponsiveContainer width="100%" height={220}>
                  <PieChart>
                    <Pie data={widgets.status_breakdown} dataKey="cnt" nameKey="status_label" cx="50%" cy="50%" innerRadius={50} outerRadius={80} paddingAngle={2}>
                      {widgets.status_breakdown.map((_, i) => (
                        <Cell key={i} fill={DONUT_COLORS[i % DONUT_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v: number) => [`${v} заявок`, ""]} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}

            {/* ROADMAP-20 (2026-10-03) — типи процедур, тепер реально
                заповнюється (раніше procurement_method_type був 100%
                NULL — sync ніколи його не писав). */}
            {widgets.procedure_types.length > 0 && (
              <div style={{ background: GRAY_BG, borderRadius: 14, padding: "20px 20px 8px" }}>
                <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
                  Типи процедур (за бюджетом)
                </div>
                <ResponsiveContainer width="100%" height={240}>
                  <PieChart>
                    <Pie
                      data={widgets.procedure_types.slice(0, 7)}
                      dataKey="budget"
                      nameKey="procedure_type"
                      cx="50%"
                      cy="50%"
                      innerRadius={50}
                      outerRadius={80}
                      paddingAngle={2}
                    >
                      {widgets.procedure_types.slice(0, 7).map((_, i) => (
                        <Cell key={i} fill={DONUT_COLORS[i % DONUT_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(v: number, _n, p: any) => [formatMoneyShort(v), PROCEDURE_TYPE_LABELS[p?.payload?.procedure_type] ?? p?.payload?.procedure_type]}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}

            {/* ROADMAP-21 — скарги на АМКУ. Нова таблиця, дані накопичуються
                поступово з кожним новим синком (а не одразу з усієї
                141К-історії — свідомо, бекфіл окремо). */}
            {widgets.complaints.length > 0 && (
              <div style={{ background: GRAY_BG, borderRadius: 14, padding: "20px 20px 8px" }}>
                <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
                  Скарги на АМКУ
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingBottom: 16 }}>
                  {widgets.complaints.map((c, i) => (
                    <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                      <span>{COMPLAINT_STATUS_LABELS[c.status] ?? c.status ?? "Невідомо"}</span>
                      <span style={{ fontWeight: 600 }}>{c.cnt}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ROADMAP-22 — договори (статус Діє/Розірвано/Скасовано). */}
            {widgets.contracts.length > 0 && (
              <div style={{ background: GRAY_BG, borderRadius: 14, padding: "20px 20px 8px" }}>
                <div style={{ fontSize: 12, letterSpacing: 1.5, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 12 }}>
                  Договори
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8, paddingBottom: 16 }}>
                  {widgets.contracts.map((c, i) => (
                    <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 13 }}>
                      <span>{CONTRACT_STATUS_LABELS[c.status] ?? c.status ?? "Невідомо"}</span>
                      <span style={{ display: "flex", gap: 10, alignItems: "baseline" }}>
                        <span style={{ color: MUTED, fontSize: 11.5 }}>{formatMoneyShort(c.amount)}</span>
                        <span style={{ fontWeight: 600 }}>{c.cnt}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <div>
        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
          Тендери з участю компанії {bids.length > 0 ? `(${bids.length})` : ""}
        </div>
        {bids.length === 0 ? (
          <div style={{ color: MUTED, fontSize: 14 }}>Даних про участь у тендерах немає.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column" }}>
            {bids.map((b: any, i: number) => {
              const t: any = b.tenders;
              if (!t) return null;
              return (
                <Link
                  key={i}
                  href={`/tenders/${t.id}`}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 16,
                    padding: "16px 0",
                    borderBottom: `1px solid ${LINE}`,
                    textDecoration: "none",
                    color: "#1C1B1A",
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 500, fontSize: 15, display: "flex", alignItems: "center", gap: 8 }}>
                      {b.is_winner && <span style={{ color: "#D4A017" }}>🏆</span>}
                      {t.title}
                    </div>
                    <div style={{ color: MUTED, fontSize: 13 }}>
                      {t.buyers?.name ?? "—"} · {t.buyers?.region ?? "—"}
                    </div>
                  </div>
                  <div style={{ fontWeight: 500, fontSize: 15, flexShrink: 0 }}>
                    {formatMoney(b.bid_amount, t.currency)}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
