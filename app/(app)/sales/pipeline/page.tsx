import { redirect } from "next/navigation";

// "Мій конвеєр лотів" тепер живе на /sales/account (2026-09-25, друга
// правка того ж дня — користувач помітив, що /account показував конвеєр
// лотів навіть коли навігація стоїть на вкладці "Тендери", бо /account
// не починається з "/sales" і AppShell завжди рахував це тендерним
// контекстом). Старе посилання лишається редіректом для сумісності.
export default function SalesPipelineRedirect() {
  redirect("/sales/account");
}
