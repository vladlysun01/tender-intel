"use client";

/**
 * app/(app)/sales/address/page.tsx
 *
 * "Усі лоти за цією адресою" — окрема сторінка (запит користувача,
 * 2026-09-26, продовження роботи над картою: "потрібно вказувати відразу
 * що там є збіг за декількома параметрами... і показати весь список
 * лотів за цією адресою і можна було відкрити даний список... і зробити
 * якісь дії, наприклад зберегти чи кинути на деск команді").
 *
 * Група визначається РІВНІСТЮ lat/lng з повною точністю (не за текстовою
 * адресою — вона часто відсутня чи по-різному відформатована для того
 * самого об'єкта). Перевірено на реальних даних: 1168 таких груп по
 * Україні, 6041 лот сумарно, до 197 лотів на одній точній адресі — той
 * самий об'єкт регулярно перевиставляється на торги повторно.
 *
 * lat/lng приходять у URL напряму з карти (?lat=...&lng=...) — ті самі
 * значення, що вже завантажені в браузері на карті (jsонове число →
 * рядок → назад у число), без додаткового запиту "спочатку знайти лот за
 * id". eq() на double precision тут працює надійно, бо JS Number.
 * toString() дає найкоротший рядок, що однозначно парситься назад у той
 * самий double — тобто рівність зберігається через URL і назад.
 */

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { track } from "@/lib/track";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const GRAY_BG = "#F3F3F1";
const AMBER = "#92400E";

type AddressLot = {
  id: string;
  title: string;
  description: string | null;
  selling_method: string | null;
  status: string | null;
  value_amount: number | null;
  currency: string | null;
  region: string | null;
  locality: string | null;
  street_address: string | null;
  seller_name: string | null;
  seller_edrpou: string | null;
  date_modified: string | null;
};

function methodLabel(m: string | null): string {
  if (!m) return "—";
  if (/privatization/i.test(m)) return "Приватизація";
  if (/landrental/i.test(m)) return "Оренда землі";
  if (/lease/i.test(m)) return "Оренда майна";
  if (/railwaycargo/i.test(m)) return "Залізничні вантажі";
  if (/subsoil/i.test(m)) return "Надра";
  if (/sell/i.test(m)) return "Продаж майна";
  return m.replace(/^legacy/i, "").replace(/-.*/, "").replace(/([a-z])([A-Z])/g, "$1 $2").trim() || m;
}

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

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

function isActive(status: string | null) {
  return !!status && status.startsWith("active");
}

function AddressLotsInner() {
  const params = useSearchParams();
  const lat = Number(params.get("lat"));
  const lng = Number(params.get("lng"));
  const validCoords = Number.isFinite(lat) && Number.isFinite(lng);

  const [lots, setLots] = useState<AddressLot[]>([]);
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [team, setTeam] = useState<{ id: string; name: string } | null>(null);
  const [savedLotIds, setSavedLotIds] = useState<Set<string>>(new Set());
  const [sharedLotIds, setSharedLotIds] = useState<Set<string>>(new Set());
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!validCoords) {
      setLoading(false);
      return;
    }
    setLoading(true);

    const { data, error } = await supabase
      .from("sale_lots")
      .select(
        "id, title, description, selling_method, status, value_amount, currency, region, locality, street_address, seller_name, seller_edrpou, date_modified"
      )
      .eq("lat", lat)
      .eq("lng", lng)
      .order("date_modified", { ascending: false });

    if (error) {
      console.error("Помилка завантаження лотів за адресою:", error);
    }
    setLots((data ?? []) as AddressLot[]);
    track("sales_address_group_view", { lat, lng, count: data?.length ?? 0 });

    const {
      data: { session },
    } = await supabase.auth.getSession();
    const user = session?.user ?? null;
    setUserId(user?.id ?? null);

    if (user) {
      const teamRes = await fetch("/api/team", { headers: { Authorization: `Bearer ${session!.access_token}` } });
      const teamBody = await teamRes.json().catch(() => ({}));
      const activeTeam = teamBody.team ? { id: teamBody.team.id, name: teamBody.team.name } : null;
      setTeam(activeTeam);

      const { data: personal } = await supabase.from("saved_lots").select("lot_id").eq("user_id", user.id).is("team_id", null);
      setSavedLotIds(new Set((personal ?? []).map((r: any) => r.lot_id)));

      if (activeTeam) {
        const { data: teamRows } = await supabase.from("saved_lots").select("lot_id").eq("team_id", activeTeam.id);
        setSharedLotIds(new Set((teamRows ?? []).map((r: any) => r.lot_id)));
      }
    }

    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng, validCoords]);

  useEffect(() => {
    load();
  }, [load]);

  async function toggleSave(lotId: string) {
    if (!userId) return;
    setBusyId(lotId);
    if (savedLotIds.has(lotId)) {
      await supabase.from("saved_lots").delete().eq("user_id", userId).eq("lot_id", lotId).is("team_id", null);
      setSavedLotIds((prev) => {
        const next = new Set(prev);
        next.delete(lotId);
        return next;
      });
    } else {
      await supabase.from("saved_lots").insert({ user_id: userId, lot_id: lotId });
      setSavedLotIds((prev) => new Set(prev).add(lotId));
      track("sales_address_group_save", { lotId });
    }
    setBusyId(null);
  }

  async function toggleShareWithTeam(lotId: string) {
    if (!team || !userId) return;
    setBusyId(lotId);
    if (sharedLotIds.has(lotId)) {
      await supabase.from("saved_lots").delete().eq("team_id", team.id).eq("lot_id", lotId);
      setSharedLotIds((prev) => {
        const next = new Set(prev);
        next.delete(lotId);
        return next;
      });
    } else {
      await supabase.from("saved_lots").insert({ user_id: userId, lot_id: lotId, team_id: team.id });
      setSharedLotIds((prev) => new Set(prev).add(lotId));
      track("sales_address_group_share_with_team", { lotId });
    }
    setBusyId(null);
  }

  if (!validCoords) {
    return (
      <div style={{ maxWidth: 800, margin: "0 auto", padding: "60px 32px" }}>
        <p style={{ color: MUTED }}>Не вказано координати адреси.</p>
        <Link href="/sales/map" style={{ color: GREEN, fontWeight: 600 }}>
          ← До карти
        </Link>
      </div>
    );
  }

  const first = lots[0];

  return (
    <div style={{ maxWidth: 900, margin: "0 auto", padding: "40px 32px" }}>
      <Link
        href="/sales/map"
        style={{ display: "inline-flex", alignItems: "center", gap: 6, color: MUTED, fontSize: 13.5, textDecoration: "none", marginBottom: 20 }}
      >
        ← До карти
      </Link>

      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 8 }}>
        Одна точна адреса
      </div>
      <h1 style={{ fontSize: 26, fontWeight: 500, marginBottom: 6 }}>
        {loading ? "Завантаження…" : first?.street_address || [first?.locality, first?.region].filter(Boolean).join(", ") || "Адреса без опису"}
      </h1>
      {!loading && (
        <p style={{ color: MUTED, fontSize: 14, marginBottom: 8 }}>
          {[first?.locality, first?.region].filter(Boolean).join(", ")}
        </p>
      )}
      {!loading && (
        <p style={{ color: MUTED, fontSize: 13.5, marginBottom: 28 }}>
          🏢 {lots.length} {lots.length === 1 ? "лот" : lots.length < 5 ? "лоти" : "лотів"} за цією точною адресою (той самий
          об&apos;єкт міг перевиставлятись на торги повторно, або продавець виставив кілька окремих лотів разом).
        </p>
      )}

      {loading && <div style={{ color: MUTED, padding: "40px 0" }}>Завантаження…</div>}

      {!loading && lots.length === 0 && <div style={{ color: MUTED, padding: "40px 0" }}>Лотів за цією адресою не знайдено.</div>}

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {lots.map((lot) => {
          const saved = savedLotIds.has(lot.id);
          const shared = sharedLotIds.has(lot.id);
          const busy = busyId === lot.id;
          return (
            <div
              key={lot.id}
              style={{
                border: `1px solid ${LINE}`,
                borderRadius: 12,
                padding: "16px 18px",
                background: isActive(lot.status) ? "#fff" : GRAY_BG,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 240 }}>
                  <div style={{ fontSize: 11, color: GREEN, fontWeight: 600, textTransform: "uppercase", marginBottom: 4 }}>
                    {methodLabel(lot.selling_method)}
                  </div>
                  <Link href={`/sales/${lot.id}`} style={{ fontSize: 14.5, fontWeight: 500, color: "#1C1B1A", textDecoration: "none", lineHeight: 1.4 }}>
                    {lot.title}
                  </Link>
                  <div style={{ fontSize: 12.5, color: MUTED, marginTop: 6 }}>
                    {lot.seller_name ?? "—"}
                    {lot.status && (
                      <>
                        {" · "}
                        <span style={{ color: isActive(lot.status) ? GREEN : AMBER, fontWeight: 600 }}>
                          {STATUS_LABELS[lot.status] ?? lot.status}
                        </span>
                      </>
                    )}
                  </div>
                </div>
                <div style={{ textAlign: "right", flexShrink: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 700, color: GREEN, marginBottom: 8 }}>
                    {formatMoney(lot.value_amount, lot.currency)}
                  </div>
                  <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                    {userId && (
                      <button
                        onClick={() => toggleSave(lot.id)}
                        disabled={busy}
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          padding: "6px 10px",
                          borderRadius: 100,
                          border: `1px solid ${saved ? GREEN : LINE}`,
                          background: saved ? "rgba(31,122,77,0.1)" : "#fff",
                          color: saved ? GREEN : MUTED,
                          cursor: busy ? "default" : "pointer",
                          opacity: busy ? 0.6 : 1,
                        }}
                      >
                        {saved ? "✓ Збережено" : "☆ Зберегти"}
                      </button>
                    )}
                    {userId && team && (
                      <button
                        onClick={() => toggleShareWithTeam(lot.id)}
                        disabled={busy}
                        style={{
                          fontSize: 12,
                          fontWeight: 600,
                          padding: "6px 10px",
                          borderRadius: 100,
                          border: `1px solid ${shared ? GREEN : LINE}`,
                          background: shared ? "rgba(31,122,77,0.1)" : "#fff",
                          color: shared ? GREEN : MUTED,
                          cursor: busy ? "default" : "pointer",
                          opacity: busy ? 0.6 : 1,
                        }}
                        title={`Кинути в деск команди «${team.name}»`}
                      >
                        {shared ? "✓ У десці команди" : "📋 У деск команди"}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default function AddressLotsPage() {
  return (
    <Suspense fallback={<div style={{ maxWidth: 900, margin: "0 auto", padding: "60px 32px", color: MUTED }}>Завантаження…</div>}>
      <AddressLotsInner />
    </Suspense>
  );
}
