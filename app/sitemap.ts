import type { MetadataRoute } from "next";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";
import { CPV_DIVISIONS } from "@/lib/cpvDivisions";

// /dashboard, /companies (список) тощо не включені — вони за логіном
// (редіректять на /login без сесії) і не несуть цінності для пошукової
// індексації.
//
// /tenders/[id] додано 2026-09-19 (SEO-аудит) — раніше сайтмап мав лише
// статичні сторінки, тож 124К+ реальних сторінок тендерів покладались
// ЛИШЕ на органічне виявлення Googlebot через внутрішні посилання —
// повільніше й неповніше для нового сайту з малим авторитетом. Активні
// (status починається з "active") — найцінніші й найчутливіші до часу,
// їх і додаємо; 23К+, з запасом під ліміт Google в 50 000 URL на один
// файл сайтмапу. Компанії (/companies/[id], щойно розблоковані в
// robots.ts) і завершені тендери — окремий крок пізніше (перевищують
// ліміт одного файлу, потребують сайтмап-індексу).
// { realtime: { transport: ws } } — без цього createClient() кидає
// синхронну помилку "Node.js 20 detected without native WebSocket
// support" у середовищі БЕЗ глобального WebSocket (Node <22, зокрема
// build-time SSG у Next.js) — той самий фікс, що вже стоїть у
// sync-prozorro-sale.ts. Знайдено 2026-09-19: цей сайтмап рендериться
// один раз під час "next build" (маршрут без динамічних параметрів →
// статичний), і саме там createClient() без transport мовчки не
// створювався, тому тендери просто не потрапляли у файл.
// revalidate=3600 — без цього маршрут лишається чистим Static Route,
// і Next.js кешує fetch-запити (включно з тими, що робить supabase-js
// всередині) НАЗАВЖДИ між білдами, підхоплюючи їх з "Restored build
// cache from previous deployment" — знайдено 2026-09-20: sitemap.xml на
// проді мав лише 7 статичних сторінок замість ~23К тендерів, хоча той
// самий запит локально повертав усі рядки. cache: "no-store" у fetch
// нижче — друга лінія захисту на випадок, якщо revalidate тут не
// підхопиться на конкретному білді.
export const revalidate = 3600;

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
  realtime: { transport: ws as any },
  global: { fetch: (url, options) => fetch(url, { ...options, cache: "no-store" }) },
});

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = "https://tender-intel.com";
  const now = new Date();

  const staticPages: MetadataRoute.Sitemap = [
    { url: `${base}/`, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${base}/pricing`, lastModified: now, changeFrequency: "monthly", priority: 0.9 },
    { url: `${base}/category`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${base}/news`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${base}/login`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/contacts`, lastModified: now, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/privacy`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${base}/terms`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${base}/refund`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
  ];

  // Статейник (scripts/generate-articles.ts) — лише опубліковані
  // (адмін схвалив у /admin/articles), нечисленні, тож без пагінації.
  const { data: articles } = await supabase
    .from("articles")
    .select("slug, published_at")
    .eq("status", "published")
    .order("published_at", { ascending: false });

  const articlePages: MetadataRoute.Sitemap = (articles ?? []).map((a) => ({
    url: `${base}/news/${a.slug}`,
    lastModified: a.published_at ? new Date(a.published_at) : now,
    changeFrequency: "monthly",
    priority: 0.5,
  }));

  // PostgREST кепить будь-який запит на 1000 рядків незалежно від
  // .limit() (та сама пастка, що вже ловили на карті аукціонів) — реальна
  // пагінація сторінками по 1000, інакше сайтмап тихо обрізався б на
  // перших 1000 активних тендерів замість усіх ~23К.
  const PAGE = 1000;
  const MAX_TENDERS = 40000;
  const tenders: { id: string; date_published: string | null }[] = [];
  for (let from = 0; from < MAX_TENDERS; from += PAGE) {
    const { data, error } = await supabase
      .from("tenders")
      .select("id, date_published")
      .like("status", "active%")
      .order("date_published", { ascending: false })
      .range(from, from + PAGE - 1);
    if (error || !data) break;
    tenders.push(...data);
    if (data.length < PAGE) break;
  }

  const tenderPages: MetadataRoute.Sitemap = tenders.map((t) => ({
    url: `${base}/tenders/${t.id}`,
    lastModified: t.date_published ? new Date(t.date_published) : now,
    changeFrequency: "weekly",
    priority: 0.7,
  }));

  // Category-сторінки (programmatic SEO, 2026-09-25) — лише ті дивізії,
  // де реально є дані (та сама перевірка, що ховає порожні картки на
  // /category), щоб не подавати Google тонкий/порожній контент.
  const { data: counts } = await supabase.rpc("get_cpv_division_counts");
  const nonEmptyDivisions = new Set((counts ?? []).filter((r: any) => Number(r.total_count) > 0).map((r: any) => r.division));
  const categoryPages: MetadataRoute.Sitemap = CPV_DIVISIONS.filter((d) => nonEmptyDivisions.has(d.code)).map((d) => ({
    url: `${base}/category/${d.code}`,
    lastModified: now,
    changeFrequency: "daily",
    priority: 0.65,
  }));

  return [...staticPages, ...articlePages, ...categoryPages, ...tenderPages];
}
