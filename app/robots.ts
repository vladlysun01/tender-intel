import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const base = "https://tender-intel-blue.vercel.app";
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Застосунок за логіном — індексувати нема сенсу (все одно редірект
        // на /login без сесії), плюс API-роути. "/sales$" — саме кінцем
        // рядка ($ підтримується Google), щоб заблокувати лише список
        // /sales, а не /sales/[id] — детальні сторінки лотів лишаються
        // індексованими, так само як /tenders/[id] (той самий підхід,
        // унікальний контент вартий органічного трафіку).
        disallow: ["/dashboard", "/companies", "/radar", "/trends", "/plans", "/calculator", "/account", "/admin", "/api/", "/sales$", "/sales/map", "/sales/pipeline", "/pipeline"],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
