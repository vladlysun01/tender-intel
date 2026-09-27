/**
 * app/api/admin/articles/[id]/route.ts
 *
 * Апрув/відхилення чернетки статті + редагування перед публікацією —
 * лише ADMIN_EMAILS. action="approve" публікує (status='published',
 * published_at=now()), action="reject" — status='rejected'. Без action,
 * але з title/excerpt/content — просто зберігає правки (не змінюючи
 * статус), щоб можна було поправити текст перед апрувом.
 */

import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requireAdmin, adminSupabaseAdmin } from "@/lib/admin";
import { postArticleToTelegram } from "@/lib/telegram";

const SITE_URL = process.env.SITE_URL ?? "https://www.tender-intel.com";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin(req);
  if (auth.ok === false) return auth.response;
  const { id } = await params;

  const body = await req.json();
  const update: Record<string, any> = {};
  const isApproveOrReject = body.action === "approve" || body.action === "reject";

  if (body.action === "approve") {
    update.status = "published";
    update.published_at = new Date().toISOString();
    update.reviewed_by = auth.email;
  } else if (body.action === "reject") {
    update.status = "rejected";
    update.reviewed_by = auth.email;
  } else {
    if (typeof body.title === "string") update.title = body.title;
    if (typeof body.excerpt === "string") update.excerpt = body.excerpt;
    if (typeof body.content === "string") update.content = body.content;
  }

  if (Object.keys(update).length === 0) {
    return NextResponse.json({ error: "Нема що оновлювати" }, { status: 400 });
  }

  let query = adminSupabaseAdmin.from("articles").update(update).eq("id", id);
  // Ідемпотентність approve/reject — запит користувача 2026-09-21
  // ("якщо нажму опублікувати знову, чи продублюється стаття?"): на сайті
  // дублю й так не було б (той самий рядок), а от у Telegram-пост пішов
  // би ВДРУГЕ. eq("status","draft") робить повторний PATCH на вже
  // опубліковану/відхилену статтю no-op'ом (0 рядків) — і публікація в
  // TG нижче природно не спрацює вдруге.
  if (isApproveOrReject) query = query.eq("status", "draft");

  const { data, error } = await query.select("slug, title, excerpt, content").maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (isApproveOrReject && !data) {
    // Уже опублікована/відхилена раніше — нічого робити не треба, це не помилка.
    return NextResponse.json({ ok: true, alreadyProcessed: true });
  }

  // /news (ISR, revalidate=3600 — app/news/page.tsx) інакше показувало б
  // застарілий список аж до години після апруву (знайдено користувачем
  // 2026-09-21: "натиснув опублікувати але статі не бачу" — сама стаття
  // вже була в базі й доступна за прямим посиланням, просто список ще не
  // перегенерувався). Скидаємо кеш одразу на approve/reject.
  if (update.status && data?.slug) {
    revalidatePath("/news");
    revalidatePath(`/news/${data.slug}`);
    revalidatePath("/sitemap.xml");
  }

  // Автопост у Telegram-канал — одна дія (approve) публікує і на сайт, і
  // в TG (запит користувача 2026-09-21). Тихо пропускається, якщо
  // TELEGRAM_BOT_TOKEN/TELEGRAM_CHANNEL_ID не задані — не блокує апрув.
  if (body.action === "approve" && data?.slug) {
    try {
      await postArticleToTelegram({ title: data.title, content: data.content, url: `${SITE_URL}/news/${data.slug}` });
    } catch (err) {
      console.error("Telegram-пост не вдався:", err);
    }
  }

  return NextResponse.json({ ok: true });
}
