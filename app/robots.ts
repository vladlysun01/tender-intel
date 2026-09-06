import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const base = "https://tender-intel-blue.vercel.app";
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Застосунок за логіном — індексувати нема сенсу (все одно редірект
        // на /login без сесії), плюс API-роути.
        disallow: ["/dashboard", "/companies", "/radar", "/trends", "/plans", "/calculator", "/account", "/admin", "/api/"],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
