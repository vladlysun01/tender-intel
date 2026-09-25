import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const base = "https://tender-intel.com";
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Застосунок за логіном — індексувати нема сенсу (все одно редірект
        // на /login без сесії), плюс API-роути.
        //
        // Правка 2026-09-25 (нічна сесія, лівер 7): попередня версія цього
        // файлу ЯВНО дозволяла /tenders/[id], /companies/[id], /sales/[id],
        // /sales/companies/[edrpou] як нібито унікальний публічний контент.
        // Перевірено живим curl: усі чотири — сторінки під (app), той самий
        // AppLayout, що клієнтським JS перевіряє сесію й анонімного відвідувача
        // (і так само Googlebot — він виконує JS) редіректить на голий
        // /login. Тобто ці 24К+ URL місяцями подавались Google як
        // індексовані, а насправді не резолвились у жоден унікальний
        // контент — марна витрата crawl budget і потенційно шкідливий
        // сигнал якості сайту. Реальна публічна SEO-поверхня — сторінки
        // категорій нижче (/category/[code], /sales-category/[method]):
        // вони показують реальні заголовки/суми БЕЗ входу, а вглиб ведуть
        // чесно через /login?redirect=..., не прикидаючись відкритими.
        disallow: [
          "/dashboard", "/tenders/", "/companies", "/radar", "/trends", "/plans", "/calculator", "/account", "/admin", "/api/",
          "/sales$", "/sales/", "/pipeline", "/desk",
          // /team пропущено в попередньому SEO-аудиті (2026-09-24) — та сама
          // логіка "$": сама сторінка команди за логіном без унікального
          // публічного контенту, а /team/join?token=... лишається
          // індексованим (не завадить, реального трафіку туди й не буде).
          "/team$",
        ],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
