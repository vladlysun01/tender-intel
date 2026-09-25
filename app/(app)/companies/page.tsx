"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import DigestButton from "@/app/DigestButton";
import CompanyRiskSignals from "@/app/CompanyRiskSignals";
import CompanyEdrInfo from "@/app/CompanyEdrInfo";
import CompanyDebtInfo from "@/app/CompanyDebtInfo";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";

type Company = {
  id: string;
  name: string;
  edrpou: string;
  region: string | null;
  total_bids: number;
  total_wins: number;
};

const selectStyle: React.CSSProperties = {
  padding: "10px 14px",
  border: `1px solid ${LINE}`,
  borderRadius: 8,
  fontFamily: "'Inter', sans-serif",
  fontSize: 14,
  color: "#1C1B1A",
  background: "white",
};

const PAGE_SIZE = 50;

export default function CompaniesPage() {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [dossiers, setDossiers] = useState<Record<string, any>>({});
  const [edrInfo, setEdrInfo] = useState<Record<string, any>>({});
  const [debtInfo, setDebtInfo] = useState<Record<string, any[]>>({});
  const [dossierLoading, setDossierLoading] = useState<string | null>(null);

  const [compareMode, setCompareMode] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  // Раніше selectedCompanies бралось фільтром з companies (поточна
  // сторінка списку) — тому вибрана на сторінці 1 компанія зникала з
  // порівняння, щойно переходиш на сторінку 2 (companies повністю
  // перезаписується новим запитом, а selected — лише список id, без
  // самих даних). Знайдено користувачем 2026-09-19: "не можу зрівняти
  // дві компанії на різних сторінках". Тепер зберігаємо повні обʼєкти
  // вибраних компаній окремо, незалежно від того, яка сторінка списку
  // зараз завантажена.
  const [selectedCompanyMap, setSelectedCompanyMap] = useState<Record<string, Company>>({});

  const [page, setPage] = useState(0);
  const [totalCount, setTotalCount] = useState(0);

  // Стеження за компанією-конкурентом
  const [watchOpenId, setWatchOpenId] = useState<string | null>(null);
  const [watchEmail, setWatchEmail] = useState("");
  const [watchFrequency, setWatchFrequency] = useState<"instant" | "weekly">("instant");
  const [watchStatus, setWatchStatus] = useState<Record<string, "idle" | "saving" | "done" | "error" | "already">>({});

  useEffect(() => {
    loadCompanies();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  async function loadCompanies() {
    setLoading(true);
    const from = page * PAGE_SIZE;
    const { data, count } = await supabase
      .from("companies")
      // count: "estimated" (2026-09-25) — той самий клас timeout-ризику.
      .select("id, name, edrpou, region, total_bids, total_wins", { count: "estimated" })
      .order("total_wins", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    setCompanies(data ?? []);
    if (count != null) setTotalCount(count);
    setLoading(false);
  }

  async function ensureDossier(company: Company) {
    if (dossiers[company.id]) return;
    setDossierLoading(company.id);
    // Ризик-сигнали (get_company_risk_signals) тягнемо тим самим запитом,
    // що й аналітику — раніше цей блок був тільки на повній сторінці
    // компанії (CompanyDetail.tsx), на списку його не було взагалі.
    // edr_extract (scripts/sync-edr.ts) — прямі факти з відкритого ЄДР
    // (керівник, банкрутство, статус), окремо від статистики.
    const [{ data, error }, { data: riskData }, { data: edrData }, { data: debtData }] = await Promise.all([
      supabase.rpc("get_company_analytics", { p_company_id: company.id }),
      supabase.rpc("get_company_risk_signals", { p_company_id: company.id }),
      supabase.from("edr_extract").select("*").eq("edrpou", company.edrpou).maybeSingle(),
      supabase.from("debtor_records").select("id, vp_ordernum, vd_cat, org_name").eq("edrpou", company.edrpou),
    ]);
    if (!error && data && data[0]) {
      setDossiers((prev) => ({ ...prev, [company.id]: { ...data[0], ...(riskData?.[0] ?? {}) } }));
    }
    if (edrData) setEdrInfo((prev) => ({ ...prev, [company.id]: edrData }));
    setDebtInfo((prev) => ({ ...prev, [company.id]: debtData ?? [] }));
    setDossierLoading(null);
  }

  async function toggleExpand(company: Company) {
    if (expandedId === company.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(company.id);
    await ensureDossier(company);
  }

  async function toggleSelect(company: Company) {
    if (selected.includes(company.id)) {
      setSelected(selected.filter((id) => id !== company.id));
      setSelectedCompanyMap((prev) => {
        const next = { ...prev };
        delete next[company.id];
        return next;
      });
      return;
    }
    if (selected.length >= 2) return; // максимум 2 для порівняння
    setSelected([...selected, company.id]);
    setSelectedCompanyMap((prev) => ({ ...prev, [company.id]: company }));
    await ensureDossier(company);
  }

  async function submitWatch(companyId: string) {
    if (!watchEmail || !watchEmail.includes("@")) {
      setWatchStatus((prev) => ({ ...prev, [companyId]: "error" }));
      return;
    }
    setWatchStatus((prev) => ({ ...prev, [companyId]: "saving" }));
    const { error } = await supabase.from("company_watches").insert({
      company_id: companyId,
      email: watchEmail,
      frequency: watchFrequency,
    });
    if (error) {
      // unique(company_id, email) — якщо вже стежить, це не помилка користувача
      if (error.code === "23505") {
        setWatchStatus((prev) => ({ ...prev, [companyId]: "already" }));
      } else {
        setWatchStatus((prev) => ({ ...prev, [companyId]: "error" }));
      }
      return;
    }
    setWatchStatus((prev) => ({ ...prev, [companyId]: "done" }));
  }

  const selectedCompanies = selected.map((id) => selectedCompanyMap[id]).filter(Boolean);

  return (
    <div className="page-pad" style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        TenderIntel · компанії
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
        <h1 style={{ fontSize: 32, fontWeight: 500 }}>Топ компаній за перемогами</h1>
        <button
          onClick={() => {
            setCompareMode((v) => !v);
            setSelected([]);
            setSelectedCompanyMap({});
          }}
          style={{
            background: compareMode ? GREEN : "white",
            color: compareMode ? "white" : "#1C1B1A",
            border: `1px solid ${compareMode ? GREEN : LINE}`,
            padding: "10px 20px",
            borderRadius: 100,
            fontSize: 14,
            fontWeight: 500,
            cursor: "pointer",
          }}
        >
          {compareMode ? "✕ Скасувати порівняння" : "⇄ Порівняти компанії"}
        </button>
      </div>

      {compareMode && (
        <div style={{ background: GRAY_BG, borderRadius: 12, padding: "16px 24px", marginBottom: 32, fontSize: 14, color: MUTED }}>
          Вибери до двох компаній у списку нижче (клікни на чекбокс зліва), щоб побачити порівняння поруч.
        </div>
      )}

      {compareMode && selectedCompanies.length > 0 && (
        <div style={{ marginBottom: 40, overflowX: "auto" }}>
          <div style={{ minWidth: 160 + selectedCompanies.length * 160 }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: `160px repeat(${selectedCompanies.length}, 1fr)`,
              gap: 20,
              borderBottom: `2px solid #1C1B1A`,
              paddingBottom: 16,
              marginBottom: 16,
            }}
          >
            <div />
            {selectedCompanies.map((c) => (
              <div key={c.id} style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 8 }}>
                <div style={{ fontWeight: 600, fontSize: 16 }}>{c.name}</div>
                {/* Прибрати з порівняння прямо тут — запит користувача
                    2026-09-21: раніше єдиний спосіб зняти компанію був
                    знайти її чекбокс у списку нижче, а якщо вона обрана
                    на іншій сторінці пагінації — його взагалі не видно. */}
                <button
                  onClick={() => toggleSelect(c)}
                  title="Прибрати з порівняння"
                  style={{
                    background: "none",
                    border: "none",
                    color: MUTED,
                    fontSize: 16,
                    lineHeight: 1,
                    cursor: "pointer",
                    padding: 2,
                    flexShrink: 0,
                  }}
                >
                  ✕
                </button>
              </div>
            ))}
          </div>

          {[
            { label: "Перемог всього", get: (d: any) => d?.total_wins ?? "—" },
            { label: "Заявок всього", get: (d: any) => d?.total_bids ?? "—" },
            { label: "Типова знижка", get: (d: any) => (d?.avg_discount_pct != null ? `${d.avg_discount_pct}%` : "—") },
            { label: "Топ-категорія", get: (d: any) => d?.top_category ?? "—" },
            { label: "Улюблений замовник", get: (d: any) => d?.top_buyer ?? "—" },
          ].map((row) => (
            <div
              key={row.label}
              style={{
                display: "grid",
                gridTemplateColumns: `160px repeat(${selectedCompanies.length}, 1fr)`,
                gap: 20,
                padding: "14px 0",
                borderBottom: `1px solid ${LINE}`,
                alignItems: "center",
              }}
            >
              <div style={{ color: MUTED, fontSize: 13 }}>{row.label}</div>
              {selectedCompanies.map((c) => (
                <div key={c.id} style={{ fontSize: 15 }}>
                  {dossierLoading === c.id ? "..." : row.get(dossiers[c.id])}
                </div>
              ))}
            </div>
          ))}
          </div>
        </div>
      )}

      {loading ? (
        <div style={{ color: MUTED }}>Завантаження...</div>
      ) : (
        <div>
          {companies.map((c) => (
            <div key={c.id} style={{ borderBottom: `1px solid ${LINE}` }}>
              <div
                className="row-collapse"
                style={{
                  display: "grid",
                  gridTemplateColumns: compareMode ? "32px 1fr 120px 120px 110px" : "1fr 120px 120px 110px",
                  gap: 16,
                  padding: "18px 0",
                  alignItems: "center",
                }}
              >
                {compareMode && (
                  <input
                    type="checkbox"
                    checked={selected.includes(c.id)}
                    onChange={() => toggleSelect(c)}
                    disabled={!selected.includes(c.id) && selected.length >= 2}
                    style={{ width: 18, height: 18, cursor: "pointer" }}
                  />
                )}
                <div onClick={() => !compareMode && toggleExpand(c)} style={{ cursor: compareMode ? "default" : "pointer" }}>
                  {compareMode ? (
                    <div style={{ fontWeight: 500 }}>{c.name}</div>
                  ) : (
                    <Link
                      href={`/companies/${c.id}`}
                      onClick={(e) => e.stopPropagation()}
                      style={{ fontWeight: 500, color: "#1C1B1A", textDecoration: "none" }}
                    >
                      {c.name}
                    </Link>
                  )}
                  <div style={{ color: MUTED, fontSize: 13, display: "flex", gap: 8, alignItems: "center" }}>
                    <span>ЄДРПОУ {c.edrpou} · {c.region ?? "—"}</span>
                    <a
                      href={`https://opendatabot.ua/c/${c.edrpou}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => e.stopPropagation()}
                      style={{ color: GREEN, textDecoration: "none" }}
                    >
                      контакти ↗
                    </a>
                  </div>
                </div>
                <div style={{ fontSize: 14 }}>{c.total_wins} перемог</div>
                <div style={{ fontSize: 14, color: MUTED }}>{c.total_bids} заявок</div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setWatchOpenId(watchOpenId === c.id ? null : c.id);
                    setWatchStatus((prev) => ({ ...prev, [c.id]: prev[c.id] === "done" ? "done" : "idle" }));
                  }}
                  style={{
                    ...selectStyle,
                    padding: "6px 14px",
                    fontSize: 13,
                    cursor: "pointer",
                    background: watchStatus[c.id] === "done" || watchStatus[c.id] === "already" ? "#EFF9F3" : "white",
                    color: watchStatus[c.id] === "done" || watchStatus[c.id] === "already" ? GREEN : "#1C1B1A",
                    borderColor: watchStatus[c.id] === "done" || watchStatus[c.id] === "already" ? GREEN : LINE,
                  }}
                >
                  {watchStatus[c.id] === "done" || watchStatus[c.id] === "already" ? "🔔 Стежиш" : "🔔 Стежити"}
                </button>
              </div>

              {watchOpenId === c.id && watchStatus[c.id] !== "done" && watchStatus[c.id] !== "already" && (
                <div
                  style={{
                    background: GRAY_BG,
                    borderRadius: 12,
                    padding: "16px 20px",
                    marginBottom: 16,
                    display: "flex",
                    gap: 10,
                    alignItems: "center",
                    flexWrap: "wrap",
                  }}
                >
                  <div style={{ fontSize: 13, color: MUTED }}>
                    Отримувати email, коли "{c.name}" зʼявляється учасником чи переможцем нового тендеру:
                  </div>
                  <input
                    type="email"
                    placeholder="твій email"
                    value={watchEmail}
                    onChange={(e) => setWatchEmail(e.target.value)}
                    style={{ ...selectStyle, flex: 1, minWidth: 200 }}
                  />
                  <select
                    value={watchFrequency}
                    onChange={(e) => setWatchFrequency(e.target.value as "instant" | "weekly")}
                    style={selectStyle}
                  >
                    <option value="instant">Миттєво</option>
                    <option value="weekly">Тижневий дайджест</option>
                  </select>
                  <button
                    onClick={() => submitWatch(c.id)}
                    disabled={watchStatus[c.id] === "saving"}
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
                    {watchStatus[c.id] === "saving" ? "..." : "Підтвердити"}
                  </button>
                  {watchStatus[c.id] === "error" && (
                    <span style={{ color: "#991B1B", fontSize: 13 }}>Перевір email і спробуй ще раз</span>
                  )}
                </div>
              )}

              {!compareMode && expandedId === c.id && (
                <div style={{ background: GRAY_BG, borderRadius: 12, padding: "24px 28px", marginBottom: 20 }}>
                  {dossierLoading === c.id ? (
                    <div style={{ color: MUTED, fontSize: 14 }}>Рахую...</div>
                  ) : dossiers[c.id] ? (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 24 }}>
                      <div>
                        <div style={{ color: MUTED, fontSize: 12, textTransform: "uppercase", marginBottom: 6 }}>
                          Топ-категорія
                        </div>
                        <div style={{ fontWeight: 500 }}>{dossiers[c.id].top_category ?? "—"}</div>
                        <div style={{ color: MUTED, fontSize: 13 }}>{dossiers[c.id].top_category_wins ?? 0} перемог тут</div>
                      </div>
                      <div>
                        <div style={{ color: MUTED, fontSize: 12, textTransform: "uppercase", marginBottom: 6 }}>
                          Улюблений замовник
                        </div>
                        <div style={{ fontWeight: 500 }}>{dossiers[c.id].top_buyer ?? "—"}</div>
                        <div style={{ color: MUTED, fontSize: 13 }}>{dossiers[c.id].top_buyer_wins ?? 0} перемог тут</div>
                      </div>
                      <div>
                        <div style={{ color: MUTED, fontSize: 12, textTransform: "uppercase", marginBottom: 6 }}>
                          Типова знижка
                        </div>
                        <div style={{ fontWeight: 100, fontSize: 28 }}>
                          {dossiers[c.id].avg_discount_pct != null ? `${dossiers[c.id].avg_discount_pct}%` : "—"}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div style={{ color: MUTED, fontSize: 14 }}>Даних недостатньо.</div>
                  )}
                  {edrInfo[c.id] && <CompanyEdrInfo edr={edrInfo[c.id]} />}
                  <CompanyDebtInfo debts={debtInfo[c.id]} />
                  {dossiers[c.id] && (
                    <div style={{ marginTop: 20, paddingTop: 20, borderTop: `1px solid ${LINE}` }}>
                      <CompanyRiskSignals risk={dossiers[c.id]} />
                    </div>
                  )}
                  <div style={{ marginTop: 20, paddingTop: 20, borderTop: `1px solid ${LINE}` }}>
                    <DigestButton entityType="company" entityId={c.id} size="compact" />
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {!loading && totalCount > PAGE_SIZE && (
        <div className="pager-wrap">
          <div style={{ color: MUTED, fontSize: 13 }}>
            {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, totalCount)} з {totalCount.toLocaleString("uk-UA")}
          </div>
          <div className="pager-row" style={{ alignItems: "center" }}>
            <button
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              style={{ ...selectStyle, cursor: page === 0 ? "default" : "pointer", opacity: page === 0 ? 0.4 : 1 }}
            >
              ← Назад
            </button>

            {(() => {
              const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
              const pageButtonStyle = (isActive: boolean): React.CSSProperties => ({
                width: 36,
                height: 36,
                flexShrink: 0,
                borderRadius: 8,
                border: `1px solid ${isActive ? GREEN : LINE}`,
                background: isActive ? GREEN : "white",
                color: isActive ? "white" : "#1C1B1A",
                fontSize: 13,
                fontWeight: 500,
                cursor: "pointer",
              });
              const pageNumbers: (number | "...")[] = [];
              for (let i = 0; i < totalPages; i++) {
                if (i === 0 || i === totalPages - 1 || Math.abs(i - page) <= 2) {
                  pageNumbers.push(i);
                } else if (pageNumbers[pageNumbers.length - 1] !== "...") {
                  pageNumbers.push("...");
                }
              }
              return pageNumbers.map((p, idx) =>
                p === "..." ? (
                  <span key={`ellipsis-${idx}`} style={{ color: MUTED, padding: "0 4px" }}>
                    …
                  </span>
                ) : (
                  <button key={p} onClick={() => setPage(p)} style={pageButtonStyle(p === page)}>
                    {p + 1}
                  </button>
                )
              );
            })()}

            <button
              onClick={() => setPage((p) => p + 1)}
              disabled={(page + 1) * PAGE_SIZE >= totalCount}
              style={{
                ...selectStyle,
                cursor: (page + 1) * PAGE_SIZE >= totalCount ? "default" : "pointer",
                opacity: (page + 1) * PAGE_SIZE >= totalCount ? 0.4 : 1,
              }}
            >
              Далі →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
