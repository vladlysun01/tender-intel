/**
 * app/api/calendar/[token]/route.ts
 *
 * ROADMAP-18, ідея №3 (2026-09-30) — "Календар дедлайнів". Публічний
 * (без auth-заголовків — так підписуються Google/Apple Calendar) ICS-фід
 * на секретний calendar_token юзера (не user_id — той вгадати
 * тривіально). Live-підписка: людина один раз додає URL у календар, і
 * він сам оновлюється, коли змінюється Bid Pipeline — жодної повторної
 * дії після першого разу.
 *
 * Дедлайни лише зі статусів saved/preparing/reviewing (get_calendar_deadlines) —
 * після submitted/won/lost дедлайн подачі вже неактуальний.
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabaseAdmin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const SITE_URL = process.env.SITE_URL ?? "https://www.tender-intel.com";

// RFC 5545: escape \, ; , та перетворити реальні переноси рядків
// (в назвах тендерів трапляються \r\n, побачено на реальних даних) на
// літеральний "\n", інакше календарні клієнти ламають парсинг поля.
function escapeIcsText(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

// RFC 5545: рядки довші за 75 октетів треба "фолдити" — розбити на
// продовження з одним пробілом на початку кожного наступного рядка.
function foldIcsLine(line: string): string {
  const bytes = Buffer.from(line, "utf8");
  if (bytes.length <= 75) return line;
  const chunks: string[] = [];
  let rest = line;
  let first = true;
  while (Buffer.from(rest, "utf8").length > (first ? 75 : 74)) {
    let cut = first ? 75 : 74;
    // не різати посеред багатобайтового UTF-8 символу
    while (Buffer.from(rest.slice(0, cut), "utf8").length > (first ? 75 : 74)) cut--;
    chunks.push((first ? "" : " ") + rest.slice(0, cut));
    rest = rest.slice(cut);
    first = false;
  }
  chunks.push(" " + rest);
  return chunks.join("\r\n");
}

function toIcsDate(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(token)) {
    return NextResponse.json({ error: "Невірний токен" }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin.rpc("get_calendar_deadlines", { p_token: token });
  if (error) {
    return NextResponse.json({ error: "Не вдалось отримати дедлайни" }, { status: 500 });
  }

  const now = toIcsDate(new Date());
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//TenderIntel//Deadline Calendar//UK",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:TenderIntel — дедлайни подачі заявок",
    "X-WR-TIMEZONE:Europe/Kyiv",
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
  ];

  for (const row of data ?? []) {
    if (!row.deadline) continue;
    const dt = new Date(row.deadline);
    const uid = `tender-${row.tender_id}@tender-intel.com`;
    const summary = escapeIcsText(`Дедлайн подачі: ${row.title}`);
    // Кожну частину екрануємо ОКРЕМО, а тоді склеюємо буквальним "\n" —
    // якщо екранувати ПІСЛЯ join("\\n"), escapeIcsText() ще раз екранує
    // вже вставлений бекслеш ("\n" → "\\n" — подвійне екранування, реальний
    // баг, знайдений на живому деплої: календарний клієнт показав би
    // буквальний текст "\n" замість переносу рядка).
    const descriptionParts = [row.buyer_name ? `Замовник: ${row.buyer_name}` : null, `${SITE_URL}/tenders/${row.tender_id}`].filter(
      (p): p is string => !!p
    );
    const description = descriptionParts.map(escapeIcsText).join("\\n");

    lines.push(
      "BEGIN:VEVENT",
      `UID:${uid}`,
      `DTSTAMP:${now}`,
      `DTSTART:${toIcsDate(dt)}`,
      `DTEND:${toIcsDate(dt)}`,
      ...foldIcsLine(`SUMMARY:${summary}`).split("\r\n"),
      ...foldIcsLine(`DESCRIPTION:${description}`).split("\r\n"),
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      "DESCRIPTION:Дедлайн подачі заявки завтра",
      "TRIGGER:-P1D",
      "END:VALARM",
      "END:VEVENT"
    );
  }

  lines.push("END:VCALENDAR");

  return new NextResponse(lines.join("\r\n") + "\r\n", {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="tender-intel-deadlines.ics"',
      "Cache-Control": "public, max-age=1800",
    },
  });
}
