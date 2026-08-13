"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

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

export default function CompaniesPage() {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [dossiers, setDossiers] = useState<Record<string, any>>({});
  const [dossierLoading, setDossierLoading] = useState<string | null>(null);

  const [compareMode, setCompareMode] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);

  useEffect(() => {
    loadCompanies();
  }, []);

  async function loadCompanies() {
    setLoading(true);
    const { data } = await supabase
      .from("companies")
      .select("id, name, edrpou, region, total_bids, total_wins")
      .order("total_wins", { ascending: false })
      .limit(100);
    setCompanies(data ?? []);
    setLoading(false);
  }

  async function ensureDossier(companyId: string) {
    if (dossiers[companyId]) return;
    setDossierLoading(companyId);
    const { data, error } = await supabase.rpc("get_company_analytics", { p_company_id: companyId });
    if (!error && data && data[0]) {
      setDossiers((prev) => ({ ...prev, [companyId]: data[0] }));
    }
    setDossierLoading(null);
  }

  async function toggleExpand(company: Company) {
    if (expandedId === company.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(company.id);
    await ensureDossier(company.id);
  }

  async function toggleSelect(companyId: string) {
    if (selected.includes(companyId)) {
      setSelected(selected.filter((id) => id !== companyId));
      return;
    }
    if (selected.length >= 2) return; // максимум 2 для порівняння
    setSelected([...selected, companyId]);
    await ensureDossier(companyId);
  }

  const selectedCompanies = companies.filter((c) => selected.includes(c.id));

  return (
    <div style={{ maxWidth: 1100, margin: "0 auto", padding: "60px 32px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        TenderIntel · компанії
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
        <h1 style={{ fontSize: 32, fontWeight: 500 }}>Топ компаній за перемогами</h1>
        <button
          onClick={() => {
            setCompareMode((v) => !v);
            setSelected([]);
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
        <div style={{ marginBottom: 40 }}>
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
              <div key={c.id} style={{ fontWeight: 600, fontSize: 16 }}>
                {c.name}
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
      )}

      {loading ? (
        <div style={{ color: MUTED }}>Завантаження...</div>
      ) : (
        <div>
          {companies.map((c) => (
            <div key={c.id} style={{ borderBottom: `1px solid ${LINE}` }}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: compareMode ? "32px 1fr 120px 120px" : "1fr 120px 120px",
                  gap: 16,
                  padding: "18px 0",
                  alignItems: "center",
                }}
              >
                {compareMode && (
                  <input
                    type="checkbox"
                    checked={selected.includes(c.id)}
                    onChange={() => toggleSelect(c.id)}
                    disabled={!selected.includes(c.id) && selected.length >= 2}
                    style={{ width: 18, height: 18, cursor: "pointer" }}
                  />
                )}
                <div onClick={() => !compareMode && toggleExpand(c)} style={{ cursor: compareMode ? "default" : "pointer" }}>
                  <div style={{ fontWeight: 500 }}>{c.name}</div>
                  <div style={{ color: MUTED, fontSize: 13 }}>
                    ЄДРПОУ {c.edrpou} · {c.region ?? "—"}
                  </div>
                </div>
                <div style={{ fontSize: 14 }}>{c.total_wins} перемог</div>
                <div style={{ fontSize: 14, color: MUTED }}>{c.total_bids} заявок</div>
              </div>

              {!compareMode && expandedId === c.id && (
                <div style={{ background: GRAY_BG, borderRadius: 12, padding: "24px 28px", marginBottom: 20 }}>
                  {dossierLoading === c.id ? (
                    <div style={{ color: MUTED, fontSize: 14 }}>Рахую...</div>
                  ) : dossiers[c.id] ? (
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 24 }}>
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
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
