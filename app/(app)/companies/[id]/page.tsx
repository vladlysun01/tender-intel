"use client";

import { useEffect, useState, useMemo } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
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
} from "recharts";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

export default function CompanyDetailPage() {
  const params = useParams();
  const companyId = params?.id as string;

  const [company, setCompany] = useState<any>(null);
  const [dossier, setDossier] = useState<any>(null);
  const [benchmark, setBenchmark] = useState<any>(null);
  const [risk, setRisk] = useState<any>(null);
  const [bids, setBids] = useState<any[]>([]);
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

    const { data: bidsData } = await supabase
      .from("tender_bids")
      .select("bid_amount, is_winner, date_submitted, tenders(id, title, status, category, estimated_value, currency, date_published, buyers(name, region))")
      .eq("company_id", companyId)
      .order("date_submitted", { ascending: false, nullsFirst: false })
      .limit(200);
    setBids(bidsData ?? []);

    setLoading(false);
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

      {/* Тендерні ризик-сигнали — вузька, специфічна для держзакупівель
          версія того, за що YouControl бере 6500 грн/міс широким набором
          реєстрів. Рахуємо тільки з власної тендерної історії (надійно,
          завжди доступно) — формулювання навмисно обережні: це статистичні
          сигнали для перевірки, а не звинувачення чи висновок про компанію. */}
      {risk && (
        <div style={{ marginBottom: 32 }}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
            Тендерні ризик-сигнали
          </div>
          {(() => {
            const flags: string[] = [];
            if (risk.total_wins >= 3 && risk.buyer_concentration_pct >= 70) {
              flags.push(
                `${risk.buyer_concentration_pct}% усіх перемог — від одного замовника (${risk.top_buyer_name}). Може означати стабільне партнерство або обмежену конкуренцію на цих тендерах — варто перевірити умови окремо.`
              );
            }
            if (risk.category_spread_count >= 8) {
              flags.push(
                `Подавалась у ${risk.category_spread_count} різних категоріях товарів/послуг — нетипово широкий розкид для спеціалізованого постачальника.`
              );
            }
            if (risk.total_wins >= 5 && risk.recent_win_share_pct >= 70) {
              flags.push(
                `${risk.recent_win_share_pct}% перемог за останні 6 місяців — помітне прискорення активності відносно всієї історії компанії.`
              );
            }
            if (!risk.total_wins) {
              return (
                <div style={{ color: MUTED, fontSize: 14 }}>
                  Замало даних для ризик-сигналів — компанія ще не має зафіксованих перемог у нашій базі.
                </div>
              );
            }
            if (flags.length === 0) {
              return (
                <div style={{ display: "flex", alignItems: "center", gap: 10, color: MUTED, fontSize: 14 }}>
                  <span style={{ color: GREEN }}>✓</span> Явних ризик-сигналів у тендерній історії не виявлено.
                </div>
              );
            }
            return (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {flags.map((f, i) => (
                  <div
                    key={i}
                    style={{
                      display: "flex",
                      gap: 10,
                      alignItems: "flex-start",
                      background: "#FBF1DA",
                      border: "1px solid #E8D5A3",
                      borderRadius: 10,
                      padding: "12px 16px",
                      fontSize: 13.5,
                      lineHeight: 1.6,
                      color: "#6B4E12",
                    }}
                  >
                    <span>⚑</span>
                    <span>{f}</span>
                  </div>
                ))}
              </div>
            );
          })()}
          <div style={{ color: MUTED, fontSize: 12, marginTop: 10 }}>
            Рахується лише з тендерної історії в нашій базі. Судові справи, борги й санкції — окремо, за посиланням
            вище (opendatabot).
          </div>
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
