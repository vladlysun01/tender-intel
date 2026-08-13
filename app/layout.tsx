export const metadata = {
  title: "TenderIntel — моніторинг держзакупівель",
  description: "AI-моніторинг тендерів Prozorro з оцінкою шансів на перемогу",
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
