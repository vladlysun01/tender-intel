import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";
import EntityDossier from "./EntityDossier";

// Публічна індексована сторінка (як /sales/[id], /tenders/[id]) — свідомо
// НЕ в disallow-списку robots.ts. Реальний ЄДРПОУ + реальна історія
// угод — унікальний контент, вартий органічного трафіку (/companies/[id]
// на боці тендерів мав ту саму можливість, але спершу пропущену, — виправлено
// 2026-09-19).
// transport: ws — Node <22 (build-time SSG зокрема) не має глобального
// WebSocket, createClient() інакше кидає синхронну помилку.
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  realtime: { transport: ws as any },
});

type Dossier = {
  entity_name: string | null;
  as_seller_lot_count: number;
  as_seller_total_value: number | null;
  as_seller_top_method: string | null;
  as_bidder_bid_count: number;
  as_bidder_win_count: number;
  as_bidder_win_value: number | null;
};

async function getDossier(edrpou: string): Promise<Dossier | null> {
  const { data } = await supabase.rpc("get_sale_entity_dossier", { p_edrpou: edrpou }).maybeSingle();
  return data as Dossier | null;
}

export async function generateMetadata({ params }: { params: Promise<{ edrpou: string }> }): Promise<Metadata> {
  const { edrpou } = await params;
  const dossier = await getDossier(edrpou);
  if (!dossier?.entity_name) return {};

  const title = `${dossier.entity_name} — ЄДРПОУ ${edrpou} на Prozorro.Продажі | TenderIntel`;
  const description = `${dossier.entity_name} (ЄДРПОУ ${edrpou}): ${dossier.as_seller_lot_count ?? 0} лотів продано/здано в оренду, ${dossier.as_bidder_bid_count ?? 0} заявок як учасник аукціонів.`;

  return {
    title,
    description,
    alternates: { canonical: `/sales/companies/${edrpou}` },
    openGraph: { title, description },
  };
}

export default async function SaleEntityPage({ params }: { params: Promise<{ edrpou: string }> }) {
  const { edrpou } = await params;
  const dossier = await getDossier(edrpou);

  const jsonLd = dossier?.entity_name
    ? {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: dossier.entity_name,
        identifier: edrpou,
      }
    : null;

  return (
    <>
      {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />}
      <EntityDossier edrpou={edrpou} />
    </>
  );
}
