/** @type {import('next').NextConfig} */
const nextConfig = {
  // pdfjs-dist ламається, якщо Next.js намагається зібрати його через
  // webpack для серверного коду (RSC-бандлінг). Цей прапорець каже:
  // не чіпай цей пакет при збірці, хай Node сам зробить require()
  // у рантаймі, як зі звичайним npm-пакетом.
  // (у Next 15 цей прапорець переїхав з experimental.* на верхній рівень)
  serverExternalPackages: ["pdfjs-dist"],

  // Редірект зі старого vercel.app-домену на власний tender-intel.com
  // (запит користувача 2026-09-20: старе посилання/"Начальна сторінка"
  // в Safari вело на tender-intel-blue.vercel.app — той самий деплой,
  // але ОКРЕМА сесія авторизації в браузері, бо localStorage прив'язаний
  // до origin — звідси нулі в /admin, хоча дані на місці). 308 — постійний
  // редірект, зберігає шлях і метод, консолідує SEO на єдиний канонічний
  // домен.
  // Apple Pay верифікація домену (2026-10-01) — файл у public/.well-known/
  // не має розширення, тому Vercel/Next за замовчуванням віддає його як
  // application/octet-stream. Офіційна вимога Apple до цього файлу —
  // text/plain; LiqPay видав помилку на кроці верифікації, ймовірна
  // причина саме це (інших відмінностей від очікуваного вмісту/шляху
  // немає — перевірено напряму curl, вміст і шлях коректні).
  async headers() {
    return [
      {
        source: "/.well-known/apple-developer-merchantid-domain-association",
        // charset=utf-8 — точний збіг з тим, що віддає сам
        // liqpay.ua/.well-known/... (перевірено curl -I, 2026-10-02).
        headers: [{ key: "Content-Type", value: "text/plain; charset=utf-8" }],
      },
    ];
  },

  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "tender-intel-blue.vercel.app" }],
        destination: "https://tender-intel.com/:path*",
        permanent: true,
      },
    ];
  },
};

module.exports = nextConfig;
