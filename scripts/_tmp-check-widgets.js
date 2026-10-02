const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 1600 } });
  page.on("console", (msg) => { if (msg.type() === "error") console.log("CONSOLE ERROR:", msg.text()); });
  page.on("pageerror", (err) => console.log("PAGE ERROR:", err.message));

  await page.goto(process.argv[2], { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  console.log("After magic link, URL:", page.url());

  await page.goto("https://tender-intel.com/companies/fd6d5260-488a-43f6-af9a-feb763999842", { waitUntil: "networkidle" });
  await page.waitForTimeout(3000);
  console.log("Final URL:", page.url());
  const bodyText = await page.textContent("body");
  console.log("Has 'Бізнес-аналітика':", bodyText.includes("Бізнес-аналітика"));
  console.log("Has 'досьє компанії' (logged in, not redirected to login):", bodyText.includes("досьє компанії") || !page.url().includes("/login"));

  await page.screenshot({ path: "/private/tmp/claude-501/-Users-vladyslavlysun/dde037b6-2a4f-4133-b87f-944b3c11f90e/scratchpad/company-widgets.png", fullPage: true });
  await browser.close();
})();
