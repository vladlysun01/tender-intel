/**
 * lib/prozorro.ts
 *
 * Спільний доступ до публічного Prozorro API. Використовується і скриптами
 * синхронізації (тягнуть список + деталі й пишуть у Supabase тільки потрібні
 * поля), і API-роутами (тягнуть повний обʼєкт тендеру НАЖИВО, без збереження
 * в базі — щоб не роздувати сховище описом/документами/awards, які нам
 * потрібні лише в момент генерації чернетки чи аналізу документів).
 */

export const PROZORRO_API_BASE = "https://public-api.prozorro.gov.ua/api/2.5";

/** Повний сирий обʼєкт тендеру з Prozorro за його id. null, якщо тендер не знайдено/прихований. */
export async function fetchTenderDetails(tenderId: string): Promise<any | null> {
  const res = await fetch(`${PROZORRO_API_BASE}/tenders/${tenderId}`);
  if (!res.ok) return null;
  const body = await res.json();
  return body.data;
}
