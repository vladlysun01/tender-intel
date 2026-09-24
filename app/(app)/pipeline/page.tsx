/**
 * app/(app)/pipeline/page.tsx
 *
 * "Мій конвеєр" переїхав у ЛК (2026-09-25, запит користувача) — стара
 * адреса лишається як редірект, щоб не ламати збережені посилання й
 * закладки.
 */

import { redirect } from "next/navigation";

export default function PipelineRedirect() {
  redirect("/account#pipeline");
}
