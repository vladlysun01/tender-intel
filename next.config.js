/** @type {import('next').NextConfig} */
const nextConfig = {
  // pdfjs-dist ламається, якщо Next.js намагається зібрати його через
  // webpack для серверного коду (RSC-бандлінг). Цей прапорець каже:
  // не чіпай цей пакет при збірці, хай Node сам зробить require()
  // у рантаймі, як зі звичайним npm-пакетом.
  // (у Next 15 цей прапорець переїхав з experimental.* на верхній рівень)
  serverExternalPackages: ["pdfjs-dist"],
};

module.exports = nextConfig;
