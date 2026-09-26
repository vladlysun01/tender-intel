"use client";

/**
 * app/(app)/dashboard/SmartBlocks.tsx
 *
 * "Розумні блоки" — фаза 2 дашборду 2.0 (roadmap, 2026-09-24), друга
 * половина. Споживає search_criteria (SearchCriteriaSection в акаунті):
 * для кожного збереженого критерію показує нові тендери, переторги
 * (радар) і плани закупівель, що йому відповідають — без ручного пошуку
 * щоразу.
 *
 * 2026-09-25 (фідбек користувача): блок переїхав НИЖЧЕ фільтрів
 * категорії/регіону (був вище — зайва конкуренція уваги з великою
 * цифрою лічильника тендерів), рядки тендерів тепер виглядають так само,
 * як у звичайній стрічці нижче (той самий grid `1fr 160px 140px`, а не
 * стиснута картка), і додано якорне посилання вниз до звичайної стрічки.
 *
 * Радар фільтрується на клієнті (не окремою RPC-міграцією): фетчимо
 * пул кандидатів одним викликом get_recompete_radar, дотягуємо cpv_code
 * їх last_tender_id одним IN-запитом і зіставляємо з критеріями —
 * дешевше й безпечніше за зміну сигнатури вже робочої RPC.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import { CPV_DIVISIONS } from "@/lib/cpvDivisions";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";
const AMBER = "#92400E";
const AMBER_BG = "#FFFBEB";

// Той самий скорочений набір, що вже є в основній стрічці нижче — тут
// потрібні лише активні статуси, бо matchTenders() і так фільтрує на них.
const STATUS_LABELS: Record<string, string> = {
  active: "Активний",
  "active.enquiries": "Прийом запитань",
  "active.tendering": "Прийом заявок",
  "active.auction": "Аукціон",
  "active.qualification": "Кваліфікація",
  "active.awarded": "Визначено переможця",
};

type Criterion = {
  id: string;
  team_id: string | null;
  label: string;
  cpv_prefix: string | null;
  region: string | null;
  buyer_type: string | null;
  min_value: number | null;
  max_value: number | null;
  deadline_days: number | null;
  keywords: string | null;
};

type MatchTender = {
  id: string;
  title: string;
  estimated_value: number | null;
  currency: string | null;
  date_published: string | null;
  status: string | null;
  buyers: { name: string; region: string | null } | null;
};

type MatchPlan = {
  id: string;
  title: string;
  budget: number | null;
  currency: string | null;
  planned_date: string | null;
  buyers: { name: string; region: string | null } | null;
};

type RadarRow = {
  buyer_id: string;
  buyer_name: string;
  region: string | null;
  category: string;
  overdue_ratio: number;
  days_since_last: number;
  last_tender_id: string | null;
};

type BlockResult = {
  criterion: Criterion;
  tenders: MatchTender[];
  tendersCount: number;
  plans: MatchPlan[];
  plansCount: number;
  radar: RadarRow[];
};

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

function formatDate(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("uk-UA", { day: "numeric", month: "short" });
}

async function matchTenders(c: Criterion, limit = 4): Promise<{ items: MatchTender[]; count: number }> {
  let query = supabase
    .from("tenders")
    // count: "estimated" (2026-09-25) — критерій без жодного звужуючого
    // фільтра (cpv_prefix/region/...) рахував би COUNT(*) по майже всій
    // tenders, той самий клас timeout-ризику, що зламав /sales того ж дня.
    .select("id, title, estimated_value, currency, date_published, status, buyers!inner(name, region, buyer_type)", {
      count: "estimated",
    })
    .not("status", "in", "(complete,cancelled,unsuccessful)")
    .order("date_published", { ascending: false, nullsFirst: false })
    .limit(limit);

  if (c.cpv_prefix) query = query.like("cpv_code", `${c.cpv_prefix}%`);
  if (c.region) query = query.eq("buyers.region", c.region);
  if (c.buyer_type) query = query.eq("buyers.buyer_type", c.buyer_type);
  if (c.min_value) query = query.gte("estimated_value", c.min_value);
  if (c.max_value) query = query.lte("estimated_value", c.max_value);
  if (c.keywords) query = query.ilike("title", `%${c.keywords}%`);
  if (c.deadline_days) {
    const cutoff = new Date(Date.now() + c.deadline_days * 86400000).toISOString();
    query = query.lte("deadline", cutoff).gte("deadline", new Date().toISOString());
  }

  const { data, count, error } = await query;
  if (error) {
    console.error("Смарт-блок: помилка запиту тендерів", error);
    return { items: [], count: 0 };
  }
  return { items: (data as any) ?? [], count: count ?? 0 };
}

async function matchPlans(c: Criterion): Promise<{ items: MatchPlan[]; count: number }> {
  const todayISO = new Date().toISOString().slice(0, 10);
  let query = supabase
    .from("procurement_plans")
    .select("id, title, budget, currency, planned_date, buyers!inner(name, region)", { count: "estimated" })
    .or(`planned_date.gte.${todayISO},planned_date.is.null`)
    .order("planned_date", { ascending: true, nullsFirst: false })
    .limit(3);

  if (c.cpv_prefix) query = query.like("cpv_code", `${c.cpv_prefix}%`);
  if (c.region) query = query.eq("buyers.region", c.region);
  if (c.min_value) query = query.gte("budget", c.min_value);
  if (c.max_value) query = query.lte("budget", c.max_value);
  if (c.keywords) query = query.ilike("title", `%${c.keywords}%`);

  const { data, count, error } = await query;
  if (error) {
    console.error("Смарт-блок: помилка запиту планів", error);
    return { items: [], count: 0 };
  }
  return { items: (data as any) ?? [], count: count ?? 0 };
}

function matchRadar(c: Criterion, pool: RadarRow[], cpvByTenderId: Map<string, string | null>): RadarRow[] {
  return pool
    .filter((r) => {
      if (r.overdue_ratio < 0.8) return false;
      if (c.region && r.region !== c.region) return false;
      if (c.cpv_prefix) {
        const cpv = r.last_tender_id ? cpvByTenderId.get(r.last_tender_id) : null;
        if (!cpv || !cpv.startsWith(c.cpv_prefix)) return false;
      }
      return true;
    })
    .slice(0, 3);
}

const EXPANDED_LIMIT = 50;

// Раніше зірочку-обране тут навмисно НЕ додавали ("рядок і так уже
// обраний за критерієм") — але "відповідає критерію" й "збережено в
// конвеєр" виявились різними речами для користувача (2026-09-26: "не
// можу добавити в збережене тендери які знаходяться в блоці за моіми
// критеріями"). Той самий toggleFavorite/favorites, що в основній
// стрічці нижче — піднятий у батьківський page.tsx, сюди приходить
// пропсами.
function TenderRow({ t, isFavorite, onToggleFavorite }: { t: MatchTender; isFavorite: boolean; onToggleFavorite: (id: string) => void }) {
  return (
    <Link
      href={`/tenders/${t.id}`}
      style={{ display: "block", textDecoration: "none", color: "inherit", borderBottom: `1px solid ${LINE}` }}
    >
      <div
        className="row-collapse"
        style={{ display: "grid", gridTemplateColumns: "28px 1fr 160px 150px", gap: 16, padding: "16px 0", alignItems: "center" }}
      >
        <button
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onToggleFavorite(t.id);
          }}
          style={{ background: "none", border: "none", cursor: "pointer", fontSize: 18, color: isFavorite ? "#D4A017" : LINE, padding: 0 }}
          title={isFavorite ? "Прибрати з обраного" : "Додати в обране"}
        >
          ★
        </button>
        <div>
          <div style={{ fontWeight: 500, fontSize: 15, marginBottom: 4, color: "#1C1B1A" }}>{t.title}</div>
          <div style={{ color: MUTED, fontSize: 13 }}>{t.buyers?.name ?? "Невідомий замовник"} · {t.buyers?.region ?? "—"}</div>
        </div>
        <div style={{ fontWeight: 500, color: "#1C1B1A" }}>{formatMoney(t.estimated_value, t.currency)}</div>
        <div>
          <span style={{ fontSize: 12, padding: "4px 10px", borderRadius: 100, background: GRAY_BG, color: "#1C1B1A", fontWeight: 500 }}>
            {STATUS_LABELS[t.status ?? ""] ?? t.status ?? "—"}
          </span>
        </div>
      </div>
    </Link>
  );
}

export default function SmartBlocks({
  favorites,
  onToggleFavorite,
}: {
  favorites: string[];
  onToggleFavorite: (id: string) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [criteria, setCriteria] = useState<Criterion[]>([]);
  const [blocks, setBlocks] = useState<BlockResult[]>([]);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [expandedTenders, setExpandedTenders] = useState<Record<string, MatchTender[]>>({});
  const [expandLoading, setExpandLoading] = useState<Record<string, boolean>>({});

  async function toggleExpand(c: Criterion) {
    const id = c.id;
    if (expandedIds[id]) {
      setExpandedIds((prev) => ({ ...prev, [id]: false }));
      return;
    }
    if (!expandedTenders[id]) {
      setExpandLoading((prev) => ({ ...prev, [id]: true }));
      const { items } = await matchTenders(c, EXPANDED_LIMIT);
      setExpandedTenders((prev) => ({ ...prev, [id]: items }));
      setExpandLoading((prev) => ({ ...prev, [id]: false }));
    }
    setExpandedIds((prev) => ({ ...prev, [id]: true }));
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load() {
    setLoading(true);

    const { data: criteriaData } = await supabase
      .from("search_criteria")
      .select("id, team_id, label, cpv_prefix, region, buyer_type, min_value, max_value, deadline_days, keywords")
      .order("created_at", { ascending: false });

    const list = (criteriaData as Criterion[]) ?? [];
    setCriteria(list);

    if (list.length === 0) {
      setLoading(false);
      return;
    }

    const { data: radarData } = await supabase.rpc("get_recompete_radar", { p_limit: 500, p_offset: 0 });
    const radarPool: RadarRow[] = (radarData as any) ?? [];

    const tenderIds = Array.from(new Set(radarPool.map((r) => r.last_tender_id).filter(Boolean))) as string[];
    const cpvByTenderId = new Map<string, string | null>();
    if (tenderIds.length > 0) {
      const { data: cpvRows } = await supabase.from("tenders").select("id, cpv_code").in("id", tenderIds);
      (cpvRows ?? []).forEach((row: any) => cpvByTenderId.set(row.id, row.cpv_code));
    }

    const results = await Promise.all(
      list.map(async (c) => {
        const [tenders, plans] = await Promise.all([matchTenders(c), matchPlans(c)]);
        return {
          criterion: c,
          tenders: tenders.items,
          tendersCount: tenders.count,
          plans: plans.items,
          plansCount: plans.count,
          radar: matchRadar(c, radarPool, cpvByTenderId),
        };
      })
    );

    setBlocks(results);
    setLoading(false);
  }

  if (loading) {
    return <div style={{ color: MUTED, fontSize: 14, padding: "24px 0", marginBottom: 8 }}>Підбираю тендери за твоїми критеріями...</div>;
  }

  if (criteria.length === 0) {
    return (
      <div
        style={{
          background: GRAY_BG,
          borderRadius: 16,
          padding: "28px 32px",
          marginBottom: 40,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 24,
          flexWrap: "wrap",
        }}
      >
        <div>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 8 }}>
            Ще не налаштовано
          </div>
          <div style={{ fontSize: 16, fontWeight: 500, marginBottom: 4 }}>Список тендерів поки не знає, що тобі шукати</div>
          <div style={{ color: MUTED, fontSize: 14 }}>
            Додай критерій пошуку (категорія, регіон, сума) — і нові тендери, переторги та плани за твоєю сферою
            зʼявлятимуться тут самі, без ручного пошуку.
          </div>
        </div>
        <Link
          href="/account"
          style={{ background: GREEN, color: "white", border: "none", borderRadius: 8, padding: "12px 22px", fontSize: 14, fontWeight: 500, textDecoration: "none", whiteSpace: "nowrap" }}
        >
          + Додати критерій
        </Link>
      </div>
    );
  }

  return (
    <div style={{ marginBottom: 44 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 20 }}>
        <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500 }}>За твоїми критеріями</div>
        <Link href="/account" style={{ color: MUTED, fontSize: 12.5, textDecoration: "none" }}>
          Керувати критеріями →
        </Link>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 36 }}>
        {blocks.map((b) => {
          const cpvLabel = b.criterion.cpv_prefix ? CPV_DIVISIONS.find((d) => d.code === b.criterion.cpv_prefix)?.label : null;
          const isEmpty = b.tendersCount === 0 && b.radar.length === 0 && b.plansCount === 0;
          const isOpen = !!expandedIds[b.criterion.id];
          const isLoadingMore = !!expandLoading[b.criterion.id];
          const canExpand = b.tendersCount > b.tenders.length;
          const shown = isOpen ? expandedTenders[b.criterion.id] ?? b.tenders : b.tenders;

          return (
            <div key={b.criterion.id}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 2 }}>
                <div style={{ fontWeight: 500, fontSize: 16 }}>{b.criterion.label}</div>
                {b.criterion.team_id && (
                  <span
                    style={{ fontSize: 10, fontWeight: 700, letterSpacing: 0.4, textTransform: "uppercase", color: GREEN, background: "#EAF3EE", padding: "2px 7px", borderRadius: 100 }}
                  >
                    команда
                  </span>
                )}
              </div>
              {cpvLabel && <div style={{ color: MUTED, fontSize: 13, marginBottom: 14 }}>{cpvLabel}</div>}

              {isEmpty ? (
                <div style={{ color: MUTED, fontSize: 13.5, padding: "8px 0 20px", borderBottom: `1px solid ${LINE}` }}>Поки нічого нового за цим критерієм.</div>
              ) : (
                <div>
                  {b.tendersCount > 0 && (
                    <div style={{ marginBottom: b.radar.length > 0 || b.plansCount > 0 ? 20 : 0 }}>
                      <div
                        onClick={canExpand || isOpen ? () => toggleExpand(b.criterion) : undefined}
                        style={{ fontSize: 11.5, color: MUTED, textTransform: "uppercase", marginBottom: 4, cursor: canExpand || isOpen ? "pointer" : "default", display: "flex", alignItems: "center", gap: 8 }}
                      >
                        Нові тендери ({b.tendersCount})
                        {(canExpand || isOpen) && (
                          <span style={{ color: GREEN, fontWeight: 600 }}>{isLoadingMore ? "завантажую..." : isOpen ? "згорнути ▲" : "показати всі →"}</span>
                        )}
                      </div>
                      <div style={isOpen ? { maxHeight: 520, overflowY: "auto" } : undefined}>
                        {shown.map((t) => (
                          <TenderRow key={t.id} t={t} isFavorite={favorites.includes(t.id)} onToggleFavorite={onToggleFavorite} />
                        ))}
                      </div>
                    </div>
                  )}

                  {b.radar.length > 0 && (
                    <div style={{ background: AMBER_BG, borderRadius: 10, padding: "12px 16px", marginBottom: b.plansCount > 0 ? 12 : 0 }}>
                      <div style={{ fontSize: 11, color: AMBER, textTransform: "uppercase", fontWeight: 600, marginBottom: 6 }}>⏰ Очікується переторг</div>
                      {b.radar.map((r) => {
                        const row = (
                          <div key={r.buyer_id} style={{ padding: "4px 0" }}>
                            <div style={{ fontSize: 13, fontWeight: 500 }}>{r.buyer_name}</div>
                            <div style={{ fontSize: 12, color: "#78350F" }}>{r.category} · очікувалось ~{r.days_since_last} дн. тому</div>
                          </div>
                        );
                        return r.last_tender_id ? (
                          <Link key={r.buyer_id} href={`/tenders/${r.last_tender_id}`} style={{ display: "block", textDecoration: "none", color: "inherit" }}>
                            {row}
                          </Link>
                        ) : (
                          row
                        );
                      })}
                    </div>
                  )}

                  {b.plansCount > 0 && (
                    <div>
                      <div style={{ fontSize: 11.5, color: MUTED, textTransform: "uppercase", marginBottom: 6 }}>У планах закупівель ({b.plansCount})</div>
                      {b.plans.map((p) => (
                        <Link key={p.id} href="/plans" style={{ display: "block", textDecoration: "none", color: "inherit", padding: "6px 0" }}>
                          <div style={{ fontSize: 13.5, fontWeight: 500, marginBottom: 2 }}>{p.title}</div>
                          <div style={{ fontSize: 12, color: MUTED }}>{formatMoney(p.budget, p.currency)} · заплановано {formatDate(p.planned_date)}</div>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Маленька помітка-розділювач замість окремого блоку/посилання
          (фідбек користувача 2026-09-25): критерії просто закінчуються
          тут, і нижче одразу йде звичайна стрічка нових тендерів —
          той самий список, без переходу чи окремого заголовка. */}
      <div style={{ textAlign: "center", color: MUTED, fontSize: 12, letterSpacing: 0.5, margin: "28px 0 4px" }}>
        · · · далі — звичайна стрічка нових тендерів · · ·
      </div>
    </div>
  );
}
