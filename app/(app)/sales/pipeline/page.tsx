import { redirect } from "next/navigation";

// "Мій конвеєр лотів" переїхав у ЛК (2026-09-25, запит користувача — те ж
// саме, що вже сталося з тендерним конвеєром). На відміну від того разу,
// тут ЗАМІНА вже реально готова (SalesPipelineSection + SaleLotDetailPanel
// з усіма інструментами) — редірект безпечний, дані ті самі (saved_lots).
export default function SalesPipelineRedirect() {
  redirect("/account#sales-pipeline");
}
