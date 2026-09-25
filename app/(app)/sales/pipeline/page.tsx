import { redirect } from "next/navigation";

// "Мій конвеєр лотів" живе на /sales/desk (2026-09-25: перейменовано з
// /sales/account на "деск").
export default function SalesPipelineRedirect() {
  redirect("/sales/desk");
}
