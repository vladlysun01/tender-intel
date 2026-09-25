"use client";

/**
 * app/(app)/sales/account/page.tsx
 *
 * "Мій конвеєр лотів" (SalesPipelineSection) переїхав сюди з /account
 * (2026-09-25, запит користувача: "продажі мають бути в вкладці
 * продажів, видали з тендерів").
 *
 * Друга й третя правки того ж дня — "в лк в продажах лише конвеєр,
 * жодного інструмента... добав критерії пошуку, збережені продажі,
 * чернетки, сповіщення які підходять під категорію пошуку": дайджест і
 * сповіщення (уже існуючі, generic по типах — просто не рендерились
 * поза /account), плюс нові критерії пошуку (SalesSearchCriteriaSection,
 * дзеркало тендерного SearchCriteriaSection) з переглядом збігів прямо
 * під кожним критерієм, плюс "Збережені лоти" — той самий флет-список,
 * що раніше стояв поруч зі старим флет-конвеєром на /account і був
 * прибраний ЗВІДТИ (плутав біля Kanban-конвеєра тендерів), але тут, на
 * власній сторінці Продажів, і поряд з Kanban-конвеєром ЛОТІВ (а не
 * тендерів), дублювання нема — ★ у пошуку зберігає в один список,
 * конвеєр — робочий процес з нього, обидва мають сенс поруч.
 *
 * ЧЕРНЕТКИ — свідомо НЕ додано: на тендерному боці це AI-згенерований
 * текст тендерної заявки (ai_bid_drafts) поверх РЕАЛЬНОГО документообігу
 * тендера. У Prozorro.Продажі немає прямого аналога "заявки" з
 * документами так само — участь в аукціоні йде через реєстрацію/цінову
 * пропозицію, не письмову заявку. Перш ніж будувати нову AI-фічу з
 * нуля (не просто "перенести" вже готове), варто уточнити з
 * користувачем, що саме мається на увазі.
 *
 * Профіль/тариф/реферали лишаються ЛИШЕ на /account (спільні для обох
 * вкладок, дублювати нема сенсу) — звідси на них просто посилання.
 */

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import SalesPipelineSection from "@/app/(app)/account/SalesPipelineSection";
import DigestSection from "@/app/(app)/account/DigestSection";
import SalesAlertsSection from "./SalesAlertsSection";
import SalesSearchCriteriaSection from "./SalesSearchCriteriaSection";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";

const cardStyle: React.CSSProperties = {
  border: `1px solid ${LINE}`,
  borderRadius: 14,
  padding: "24px 26px",
};

function formatMoney(amount: number | null, currency: string | null) {
  if (!amount) return "—";
  return new Intl.NumberFormat("uk-UA").format(amount) + " " + (currency ?? "UAH");
}

export default function SalesAccountPage() {
  const [userId, setUserId] = useState<string | null>(null);
  const [savedLots, setSavedLots] = useState<any[]>([]);
  const [savedLoading, setSavedLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setUserId(data.user?.id ?? null));
    loadSaved();
  }, []);

  async function loadSaved() {
    setSavedLoading(true);
    const { data } = await supabase
      .from("saved_lots")
      .select("lot_id, created_at, sale_lots(id, title, value_amount, currency, region)")
      .order("created_at", { ascending: false });
    setSavedLots(data ?? []);
    setSavedLoading(false);
  }

  async function removeSaved(lotId: string) {
    setSavedLots((prev) => prev.filter((s) => s.lot_id !== lotId));
    await supabase.from("saved_lots").delete().eq("lot_id", lotId);
  }

  return (
    <div className="page-pad" style={{ maxWidth: 1400, margin: "0 auto", padding: "60px 24px" }}>
      <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
        Prozorro.Продажі · мій кабінет
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 12, marginBottom: 24 }}>
        <h1 style={{ fontSize: 32, fontWeight: 500 }}>Мій кабінет</h1>
        <Link href="/account" style={{ fontSize: 13.5, color: MUTED, textDecoration: "none" }}>
          Профіль, тариф і реферали →
        </Link>
      </div>

      <div style={{ ...cardStyle, marginBottom: 20 }}>
        <SalesPipelineSection />
      </div>

      <div style={{ ...cardStyle, marginBottom: 20 }}>
        {userId && <SalesSearchCriteriaSection currentUserId={userId} />}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 20, marginBottom: 20 }}>
        <div style={cardStyle}>
          <div style={{ fontSize: 12, letterSpacing: 2, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
            ★ Збережені лоти {savedLots.length > 0 ? `(${savedLots.length})` : ""}
          </div>
          {savedLoading ? (
            <div style={{ color: MUTED, fontSize: 14 }}>Завантаження...</div>
          ) : savedLots.length === 0 ? (
            <div style={{ color: MUTED, fontSize: 14 }}>
              Немає збережених лотів. Натисни ★ біля будь-якого лота на{" "}
              <Link href="/sales" style={{ color: GREEN }}>списку лотів</Link>, щоб зберегти.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column" }}>
              {savedLots.map((s: any) => {
                const l = s.sale_lots;
                if (!l) return null;
                return (
                  <div key={s.lot_id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, padding: "14px 0", borderBottom: `1px solid ${LINE}` }}>
                    <Link href={`/sales/${l.id}`} style={{ color: "#1C1B1A", textDecoration: "none", flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 500, fontSize: 15 }}>{l.title}</div>
                      <div style={{ color: MUTED, fontSize: 13 }}>
                        {l.region ?? "—"} · {formatMoney(l.value_amount, l.currency)}
                      </div>
                    </Link>
                    <button onClick={() => removeSaved(l.id)} style={{ background: "none", border: "none", color: MUTED, cursor: "pointer", fontSize: 13, flexShrink: 0 }}>
                      Прибрати
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div style={cardStyle}>
          {userId && <DigestSection currentUserId={userId} />}
        </div>
      </div>

      <div style={cardStyle}>
        <SalesAlertsSection />
      </div>
    </div>
  );
}
