import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const base = "https://tender-intel.com";
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Застосунок за логіном — індексувати нема сенсу (все одно редірект
        // на /login без сесії), плюс API-роути. "$" — саме кінцем рядка
        // ($ підтримується Google), щоб заблокувати лише список-сторінку,
        // а не деталі під нею — /tenders/[id], /sales/[id],
        // /sales/companies/[edrpou] і /companies/[id] лишаються
        // індексованими (унікальний контент: реальний тендер, лот чи
        // компанія з реальною історією — вартий органічного трафіку).
        // "/companies" виправлено 2026-09-19: раніше блокувало ВСЕ
        // піддерево без "$", тобто й /companies/[id] теж — реальний баг,
        // знайдений під час SEO-аудиту (сторінки компаній узагалі не
        // потрапляли в індекс), symmetричний фікс уже зробленому свого
        // часу правильно для "/sales/companies$".
        disallow: [
          "/dashboard", "/companies$", "/radar", "/trends", "/plans", "/calculator", "/account", "/admin", "/api/",
          "/sales$", "/sales/map", "/sales/pipeline", "/pipeline",
          "/sales/companies$", "/sales/radar", "/sales/trends", "/sales/calculator",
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
