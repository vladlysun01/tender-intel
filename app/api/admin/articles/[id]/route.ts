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

const SITE_URL = process.env.SITE_URL ?? "https://tender-intel.com";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin(req);
  if (auth.ok === false) return auth.response;
  const { id } = await params;

  const body = await req.json();
  const update: Record<string, any> = {};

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

  const { data, error } = await adminSupabaseAdmin
    .from("articles")
    .update(update)
    .eq("id", id)
    .select("slug, title, excerpt")
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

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
      await postArticleToTelegram({ title: data.title, excerpt: data.excerpt, url: `${SITE_URL}/news/${data.slug}` });
    } catch (err) {
      console.error("Telegram-пост не вдався:", err);
    }
  }

  return NextResponse.json({ ok: true });
}
