/**
 * scripts/copy-maplibre-worker.js
 *
 * maplibre-gl@6.x (2026-09-30, оновлено через критичну XSS-вразливість
 * GHSA-jrc7-96c5-q579) — воркер знаходить свій сусідній модуль через
 * import.meta.url, який не резолвиться через webpack/Next.js бандлер
 * ("Worker failed to load", знайдено власне живим Playwright-тестом
 * карти після оновлення — без нього кластери лотів взагалі не
 * малювались, хоча збірка й типи проходили чисто).
 *
 * Фікс (офіційна рекомендація maplibre для бандлерів, що не резолвлять
 * import.meta.url у воркерах): скопіювати maplibre-gl-worker.mjs і
 * його "сусіда" maplibre-gl-shared.mjs (відносний імпорт одне одного)
 * у public/, де вони віддаються як звичайні статичні файли за
 * передбачуваним шляхом, і вказати цей шлях через setWorkerUrl()
 * (app/(app)/sales/map/page.tsx) — замість спроби змусити бандлер
 * зрозуміти новий ESM-воркер.
 *
 * Запускається автоматично через "postinstall" — інакше після кожного
 * npm install (зокрема на Vercel) public/maplibre/ був би відсутній
 * чи застарілим.
 */

const fs = require("fs");
const path = require("path");

const SRC_DIR = path.join(__dirname, "..", "node_modules", "maplibre-gl", "dist");
const DEST_DIR = path.join(__dirname, "..", "public", "maplibre");
const FILES = ["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs"];

fs.mkdirSync(DEST_DIR, { recursive: true });

for (const file of FILES) {
  const src = path.join(SRC_DIR, file);
  const dest = path.join(DEST_DIR, file);
  if (!fs.existsSync(src)) {
    console.warn(`copy-maplibre-worker: ${file} не знайдено в ${SRC_DIR} — пропускаю (maplibre-gl не встановлено?)`);
    continue;
  }
  fs.copyFileSync(src, dest);
  console.log(`copy-maplibre-worker: скопійовано ${file}`);
}
