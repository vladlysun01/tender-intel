/**
 * lib/utm.ts
 *
 * ROADMAP-16: невеликий хелпер для позначення посилань у майбутньому
 * аутрічі (ROADMAP-09) UTM-мітками — щоб PageviewTracker.tsx міг
 * відрізнити "прийшов з нашого листа" від органіки/прямого заходу.
 * Аутріч ще не відправляється (на паузі до готовності LiqPay), тому це
 * поки не використовується в жодному реальному листі — готово наперед.
 */

export function buildUtmUrl(
  baseUrl: string,
  params: { source: string; medium: string; campaign: string }
): string {
  const url = new URL(baseUrl);
  url.searchParams.set("utm_source", params.source);
  url.searchParams.set("utm_medium", params.medium);
  url.searchParams.set("utm_campaign", params.campaign);
  return url.toString();
}
