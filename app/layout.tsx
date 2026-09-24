import type { Metadata, Viewport } from "next";
import "./globals.css";
import Footer from "./Footer";

// Поки немає власного домену — сайт живе на цій адресі Vercel. Якщо
// підключите кастомний домен, поміняти тільки тут (metadataBase керує
// абсолютними URL в og:image, canonical тощо для пошукових систем).
const SITE_URL = "https://tender-intel.com";
const SITE_TITLE = "TenderIntel — моніторинг тендерів Prozorro";
const SITE_DESCRIPTION =
  "Моніторинг державних закупівель Prozorro в реальному часі: пошук тендерів за категорією і регіоном, аналітика замовників, досьє компаній-конкурентів, радар переторгів, динаміка цін і AI-чернетка тендерної заявки.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: SITE_TITLE, template: "%s · TenderIntel" },
  description: SITE_DESCRIPTION,
  keywords: [
    "тендери Prozorro",
    "державні закупівлі",
    "моніторинг тендерів",
    "пошук тендерів України",
    "аналітика держзакупівель",
    "закупівлі Prozorro",
    "AI чернетка тендерної заявки",
    "досьє компанії тендери",
  ],
  robots: { index: true, follow: true },
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: "uk_UA",
    url: SITE_URL,
    siteName: "TenderIntel",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: "summary",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
};

// БЕЗ ЦЬОГО мобільний браузер рендерить сторінку як десктоп (~980px) і
// масштабує під екран — саме тому весь UI "поламаний" на телефоні.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

// JSON-LD Organization + WebSite — SEO-аудит 2026-09-24 ("для кращого
// рендеру"): до цього не було жодної структурованої розмітки взагалі,
// тож Google не мав звідки взяти офіційну назву/логотип для sitelinks
// чи knowledge-панелі. WebSearchAction — стандартна розмітка "search box"
// (веде на /dashboard?search=..., але фактичний пошук там клієнтський,
// query-параметр можна додати пізніше, якщо Google реально почне юзати).
const ORG_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      name: "TenderIntel",
      url: SITE_URL,
      logo: `${SITE_URL}/icon`,
    },
    {
      "@type": "WebSite",
      name: "TenderIntel",
      url: SITE_URL,
      inLanguage: "uk-UA",
    },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="uk">
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,300;9..144,500;9..144,600&family=Inter:wght@100;200;300;400;500;600;700&family=Italiana&display=swap"
          rel="stylesheet"
        />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ORG_JSON_LD) }} />
      </head>
      <body
        style={{
          margin: 0,
          background: "#FFFFFF",
          color: "#1C1B1A",
          fontFamily: "'Inter', sans-serif",
          fontWeight: 300,
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div style={{ flex: 1 }}>{children}</div>
        <Footer />
      </body>
    </html>
  );
}
