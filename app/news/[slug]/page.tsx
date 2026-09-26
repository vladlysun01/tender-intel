import type { Metadata } from "next";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";
import LegalPage from "../../LegalPage";
import ArticleBody, { articlePreviewText } from "../../ArticleBody";
import Link from "next/link";
import PageviewTracker from "../../PageviewTracker";

// Той самий патерн, що app/(app)/companies/[id]/page.tsx — сервер-рендер
// для generateMetadata/JSON-LD, індексованої сторінки конкретної новини.
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  realtime: { transport: ws as any },
});

export const revalidate = 3600;

const GREEN = "#1F7A4D";
const MUTED = "#87877F";

type ArticleRow = { title: string; excerpt: string | null; content: string; published_at: string | null };

async function getArticle(slug: string): Promise<ArticleRow | null> {
  const { data } = await supabase
    .from("articles")
    .select("title, excerpt, content, published_at")
    .eq("slug", slug)
    .eq("status", "published")
    .maybeSingle();
  return data as ArticleRow | null;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const article = await getArticle(slug);
  if (!article) return {};

  const description = article.excerpt || articlePreviewText(article.content, 160);
  return {
    title: `${article.title} | TenderIntel`,
    description,
    alternates: { canonical: `/news/${slug}` },
    openGraph: { title: article.title, description, type: "article", publishedTime: article.published_at ?? undefined },
  };
}

export default async function NewsArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const article = await getArticle(slug);

  if (!article) {
    return (
      <LegalPage eyebrow="TenderIntel · новини" title="Новину не знайдено">
        <p style={{ color: MUTED }}>
          Можливо, її ще не опубліковано або посилання застаріло.{" "}
          <Link href="/news" style={{ color: GREEN }}>
            Повернутись до новин →
          </Link>
        </p>
      </LegalPage>
    );
  }

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: article.title,
    description: article.excerpt ?? undefined,
    datePublished: article.published_at ?? undefined,
    publisher: { "@type": "Organization", name: "TenderIntel" },
  };

  return (
    <>
      <PageviewTracker />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <LegalPage eyebrow="TenderIntel · новини" title={article.title}>
        {article.published_at && (
          <div style={{ color: MUTED, fontSize: 13, marginBottom: 16 }}>
            {new Date(article.published_at).toLocaleDateString("uk-UA", { day: "numeric", month: "long", year: "numeric" })}
          </div>
        )}
        {article.excerpt && <p style={{ color: MUTED, fontStyle: "italic", marginBottom: 24 }}>{article.excerpt}</p>}
        <ArticleBody content={article.content} />
        <div style={{ marginTop: 48, paddingTop: 24, borderTop: "1px solid #E4E3DF" }}>
          <Link href="/news" style={{ color: GREEN, fontSize: 14 }}>
            ← Усі новини
          </Link>
        </div>
      </LegalPage>
    </>
  );
}
