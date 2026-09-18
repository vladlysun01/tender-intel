import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const base = "https://tender-intel-blue.vercel.app";
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Застосунок за логіном — індексувати нема сенсу (все одно редірект
        // на /login без сесії), плюс API-роути. "$" — саме кінцем рядка
        // ($ підтримується Google), щоб заблокувати лише список-сторінку,
        // а не деталі під нею — /sales/[id] і /sales/companies/[edrpou]
        // лишаються індексованими (унікальний контент: реальний лот чи
        // реальний ЄДРПОУ з історією угод — вартий органічного трафіку),
        // так само як /tenders/[id]. На відміну від /companies (тендери),
        // де свого часу випадково заблокували і /companies/[id] теж (не
        // виправлено там), тут з "/sales/companies$" зробив правильно
        // одразу.
        disallow: [
          "/dashboard", "/companies", "/radar", "/trends", "/plans", "/calculator", "/account", "/admin", "/api/",
          "/sales$", "/sales/map", "/sales/pipeline", "/pipeline",
          "/sales/companies$", "/sales/radar", "/sales/trends", "/sales/calculator",
        ],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
