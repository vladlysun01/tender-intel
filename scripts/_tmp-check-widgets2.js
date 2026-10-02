const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  await page.goto(process.argv[2], { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  await page.goto("https://tender-intel.com/companies/fd6d5260-488a-43f6-af9a-feb763999842", { waitUntil: "networkidle" });
  await page.waitForTimeout(3000);
  const el = await page.locator("text=Бізнес-аналітика").first();
  await el.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const box = await el.boundingBox();
  await page.screenshot({
    path: "/private/tmp/claude-501/-Users-vladyslavlysun/dde037b6-2a4f-4133-b87f-944b3c11f90e/scratchpad/widgets-crop.png",
    clip: { x: 0, y: box.y - 10, width: 1400, height: 420 },
  });
  await browser.close();
})();
