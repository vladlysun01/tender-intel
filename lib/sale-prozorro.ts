/**
 * lib/sale-prozorro.ts
 *
 * Той самий принцип, що lib/prozorro.ts, але для Prozorro.Продажі —
 * повний сирий об'єкт лота НАЖИВО за _id, без збереження в базі.
 */

export const SALE_PROCEDURE_API_BASE = "https://procedure.prozorro.sale/api/procedures";

/** Повний сирий об'єкт лота Prozorro.Продажі. null, якщо не знайдено. */
export async function fetchSaleLotDetails(lotId: string): Promise<any | null> {
  const res = await fetch(`${SALE_PROCEDURE_API_BASE}/${lotId}`);
  if (!res.ok) return null;
  return res.json();
}
