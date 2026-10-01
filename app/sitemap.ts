import type { MetadataRoute } from "next";
import { createClient } from "@supabase/supabase-js";
import ws from "ws";
import { CPV_DIVISIONS } from "@/lib/cpvDivisions";
import { SALE_CATEGORIES } from "@/lib/saleCategories";

// /dashboard, /companies (список) тощо не включені — вони за логіном
// (редіректять на /login без сесії) і не несуть цінності для пошукової
// індексації.
//
// /tenders/[id] БУЛО в сайтмапі з 2026-09-19 (~24К URL) — знайдено й
// прибрано 2026-09-25: та сторінка теж живе під (app) і вимагає сесію,
// тобто анонімний Googlebot (він виконує JS так само, як браузер) там
// бачив лише "Завантаження..." і клієнтський редірект на /login. Подавати
// в сайтмап тисячі URL, що для краулера самі не резолвляться в контент —
// не нейтрально, а шкідливо (марнує crawl budget, схоже на cloaking).
// Реальна публічна SEO-поверхня — сторінки категорій нижче
// (/category/[code], /sales-category/[method]): вони показують реальні
// заголовки/суми тендерів, а посилання з них ведуть на /login?redirect=...
// чесно, без прикидування, що конкретний тендер відкриється без входу.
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
  // www, НЕ apex — apex редіректить сюди (308), і sitemap з apex-адресами
  // змушував Google індексувати "сторінку з редіректом" замість реального
  // контенту. Знайдено 2026-09-27 через Search Console Page indexing:
  // 671 з 709 сторінок мали статус "Page with redirect" саме через це.
  const base = "https://www.tender-intel.com";
  const now = new Date();

  const staticPages: MetadataRoute.Sitemap = [
    { url: `${base}/`, lastModified: now, changeFrequency: "daily", priority: 1 },
    { url: `${base}/pricing`, lastModified: now, changeFrequency: "monthly", priority: 0.9 },
    // Персона-лендінги (2026-10-01, конкурентний аналіз — та сама сегментація,
    // що в /audience Влучно) — окремі сторінки під кожен сегмент клієнтів.
    { url: `${base}/for/construction`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/for/it`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/for/suppliers`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/for/agencies`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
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

  // Sales-category-сторінки (двійник вище, 2026-09-25, лівер 7) — той
  // самий принцип, тільки для Prozorro.Продажі.
  const { data: saleCounts } = await supabase.rpc("get_distinct_selling_methods");
  const nonEmptySaleCategories = new Set((saleCounts ?? []).filter((r: any) => Number(r.lot_count) > 0).map((r: any) => r.selling_method));
  const salesCategoryPages: MetadataRoute.Sitemap = [
    { url: `${base}/sales-category`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    ...SALE_CATEGORIES.filter((c) => nonEmptySaleCategories.has(c.code)).map((c) => ({
      url: `${base}/sales-category/${c.code}`,
      lastModified: now,
      changeFrequency: "daily" as const,
      priority: 0.65,
    })),
  ];

  return [...staticPages, ...articlePages, ...categoryPages, ...salesCategoryPages];
}
