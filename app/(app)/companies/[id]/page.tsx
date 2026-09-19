import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";
import CompanyDetail from "./CompanyDetail";

// Публічна індексована сторінка (як /tenders/[id], /sales/[id]) — раніше
// свідомо НЕ зроблено так (лишалась "use client"-only, без метаданих) і
// блокувалась цілим піддеревом /companies у robots.ts — реальний ЄДРПОУ +
// вся тендерна історія компанії це унікальний контент, вартий органічного
// трафіку, а не сторінка, закрита від Google. Виправлено 2026-09-19 за
// тим самим патерном, що вже правильно зроблений для /sales/companies/[edrpou].
// transport: ws — Next.js SSG/build-time (і будь-який Node <22) не має
// глобального WebSocket, а createClient() інакше кидає синхронну помилку
// (той самий фікс, що в sync-prozorro-sale.ts й app/sitemap.ts).
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  realtime: { transport: ws as any },
});

type CompanyRow = { name: string | null; edrpou: string | null; region: string | null; total_bids: number | null; total_wins: number | null };

async function getCompany(id: string): Promise<CompanyRow | null> {
  const { data } = await supabase
    .from("companies")
    .select("name, edrpou, region, total_bids, total_wins")
    .eq("id", id)
    .maybeSingle();
  return data as CompanyRow | null;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const company = await getCompany(id);
  if (!company?.name) return {};

  const title = `${company.name} — ЄДРПОУ ${company.edrpou} на Prozorro | TenderIntel`;
  const description = `${company.name} (ЄДРПОУ ${company.edrpou}${company.region ? `, ${company.region}` : ""}): ${company.total_bids ?? 0} заявок, ${company.total_wins ?? 0} перемог у тендерах Prozorro — досьє, ризик-сигнали, історія участі.`;

  return {
    title,
    description,
    alternates: { canonical: `/companies/${id}` },
    openGraph: { title, description },
  };
}

export default async function CompanyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const company = await getCompany(id);

  const jsonLd = company?.name
    ? {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: company.name,
        identifier: company.edrpou,
      }
    : null;

  return (
    <>
      {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />}
      <CompanyDetail id={id} />
    </>
  );
}
