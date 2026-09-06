import type { Viewport } from "next";
import "./globals.css";

export const metadata = {
  title: "TenderIntel — моніторинг держзакупівель",
  description: "AI-моніторинг тендерів Prozorro з оцінкою шансів на перемогу",
};

// БЕЗ ЦЬОГО мобільний браузер рендерить сторінку як десктоп (~980px) і
// масштабує під екран — саме тому весь UI "поламаний" на телефоні.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="uk">
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,300;9..144,500;9..144,600&family=Inter:wght@100;200;300;400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body
        style={{
          margin: 0,
          background: "#FFFFFF",
          color: "#1C1B1A",
          fontFamily: "'Inter', sans-serif",
          fontWeight: 300,
        }}
      >
        {children}
      </body>
    </html>
  );
}
