import { redirect } from "next/navigation";

// Перейменовано в /sales/desk (2026-09-25, запит користувача: "лк де
// конвеєр давай переіменуємо в деск"). Редірект для сумісності —
// цей URL існував лише кілька годин цього ж дня, але про всяк випадок.
export default function SalesAccountRedirect() {
  redirect("/sales/desk");
}
