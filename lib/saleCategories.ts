/**
 * lib/saleCategories.ts
 *
 * Єдине джерело правди для українських назв категорій Prozorro.Продажі
 * (значення повертає SQL-функція sale_method_category(), 2026-09-25) —
 * використовується і на /sales/trends (дропдаун), і на публічних
 * SEO-сторінках /sales-category/[метод] (лівер 7 з нічної сесії 25.09).
 * Раніше цей мапінг жив лише всередині trends/page.tsx — виніс сюди,
 * щоб не розходився при копіюванні.
 */

export type SaleCategory = { code: string; label: string };

export const SALE_CATEGORIES: SaleCategory[] = [
  { code: "lease", label: "Оренда майна" },
  { code: "sell", label: "Продаж майна" },
  { code: "landArrested", label: "Арештовані земельні ділянки" },
  { code: "landRental", label: "Оренда землі" },
  { code: "privatization", label: "Приватизація" },
  { code: "bankruptcy", label: "Банкрутство" },
  { code: "railwayCargo", label: "Залізничні вантажі" },
  { code: "alienation", label: "Відчуження майна" },
  { code: "nonperformingLoans", label: "Непрацюючі кредити" },
  { code: "subsoil", label: "Надра" },
  { code: "armaProperty", label: "Майно АРМА" },
  { code: "sanctionedAssets", label: "Санкційні активи" },
  { code: "other", label: "Інше" },
];

export const SALE_CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  SALE_CATEGORIES.map((c) => [c.code, c.label])
);

export function saleCategoryLabel(code: string | null): string {
  if (!code) return "—";
  return SALE_CATEGORY_LABELS[code] ?? code;
}

export function saleCategoryByCode(code: string): SaleCategory | undefined {
  return SALE_CATEGORIES.find((c) => c.code === code);
}
