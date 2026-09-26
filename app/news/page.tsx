import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";
import PublicNav from "../PublicNav";
import { articlePreviewText } from "../ArticleBody";
import PageviewTracker from "../PageviewTracker";

// Сервер-компонент (не "use client") — на відміну від більшості сторінок
// застосунку, список новин не потребує інтерактивності, а серверний
// рендер надійніший для індексації списку посилань (той самий підхід,
// що вже прийнято для /companies/[id] — генерувати метадані на сервері
// для SEO-критичних сторінок). transport: ws — build-time SSG фікс,
// той самий що в app/sitemap.ts.
const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  realtime: { transport: ws as any },
});

export const revalidate = 3600; // ISR — та сама пастка вічного build-кешу, що знайдено й виправлено в sitemap.ts

export const metadata: Metadata = {
  title: "Новини тендерів Prozorro | TenderIntel",
  description: "Тижневі огляди тендерного ринку, ризик-сигнали постачальників і розслідування на реальних даних Prozorro, ЄДР та реєстру боржників.",
  alternates: { canonical: "/news" },
};

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";

async function getNews() {
  const { data } = await supabase
    .from("articles")
    .select("slug, title, excerpt, content, published_at")
    .eq("kind", "news")
    .eq("status", "published")
    .order("published_at", { ascending: false })
    .limit(60);
  return data ?? [];
}

export default async function NewsPage() {
  const news = await getNews();

  return (
    <PublicNav>
      <PageviewTracker />
      <div className="page-pad" style={{ maxWidth: 760, margin: "0 auto", padding: "60px 32px 100px" }}>
        <div style={{ fontSize: 13, letterSpacing: 3, textTransform: "uppercase", color: GREEN, fontWeight: 500, marginBottom: 16 }}>
          TenderIntel · новини
        </div>
        <h1 style={{ fontFamily: "'Fraunces', serif", fontSize: 34, fontWeight: 500, marginBottom: 8 }}>Тендерний ринок у цифрах</h1>
        <p style={{ color: MUTED, fontSize: 15, marginBottom: 40, lineHeight: 1.6 }}>
          Огляди й розслідування на основі власних даних TenderIntel — тендери, ЄДР, реєстр боржників. Ніякого генеричного контенту, лише реальні цифри з нашої бази.
        </p>

        {news.length === 0 && <div style={{ color: MUTED, fontSize: 14 }}>Поки що немає опублікованих новин.</div>}

        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {news.map((a) => (
            <Link
              key={a.slug}
              href={`/news/${a.slug}`}
              style={{
                display: "block",
                padding: "20px 0",
                borderBottom: `1px solid ${LINE}`,
                textDecoration: "none",
                color: "#1C1B1A",
              }}
            >
              <div style={{ color: MUTED, fontSize: 12.5, marginBottom: 6 }}>
                {a.published_at ? new Date(a.published_at).toLocaleDateString("uk-UA", { day: "numeric", month: "long", year: "numeric" }) : ""}
              </div>
              <div style={{ fontSize: 18, fontWeight: 500, marginBottom: 6 }}>{a.title}</div>
              <div style={{ color: MUTED, fontSize: 14, lineHeight: 1.5 }}>{a.excerpt || articlePreviewText(a.content)}</div>
            </Link>
          ))}
        </div>
      </div>
    </PublicNav>
  );
}
