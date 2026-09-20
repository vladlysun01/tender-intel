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
