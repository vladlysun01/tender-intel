import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";
import SaleLotDetail from "./SaleLotDetail";

// Публічна, індексована сторінка (як /tenders/[id]) — свідомо НЕ в
// disallow-списку robots.ts. Легкий anon-запит тут лише для метаданих/
// JSON-LD, сам вміст сторінки довантажує клієнтський компонент.
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

async function getLot(id: string) {
  const { data } = await supabase
    .from("sale_lots")
    .select("title, description, value_amount, currency, region, seller_name, status")
    .eq("id", id)
    .maybeSingle();
  return data;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const lot = await getLot(id);
  if (!lot) return {};

  const title = `${lot.title} — Prozorro.Продажі | TenderIntel`;
  const description = lot.description
    ? lot.description.slice(0, 160)
    : `Аукціон: ${lot.title}. ${lot.region ?? ""}. ${lot.seller_name ?? ""}.`;

  return {
    title,
    description,
    alternates: { canonical: `/sales/${id}` },
    openGraph: { title, description },
  };
}

export default async function SaleLotPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const lot = await getLot(id);

  const jsonLd = lot
    ? {
        "@context": "https://schema.org",
        "@type": "Product",
        name: lot.title,
        description: lot.description ?? lot.title,
        offers: {
          "@type": "Offer",
          price: lot.value_amount ?? undefined,
          priceCurrency: lot.currency ?? "UAH",
          availability: lot.status === "active" ? "https://schema.org/InStock" : "https://schema.org/SoldOut",
        },
        areaServed: lot.region ?? undefined,
      }
    : null;

  return (
    <>
      {jsonLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />}
      <SaleLotDetail id={id} />
    </>
  );
}
