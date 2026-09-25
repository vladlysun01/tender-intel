import { redirect } from "next/navigation";

// "Мій конвеєр" живе на /desk (2026-09-25: /account стало особистим
// ЛК — профіль/тариф/команда, робочі інструменти переїхали на /desk).
export default function PipelineRedirect() {
  redirect("/desk");
}
