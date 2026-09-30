/**
 * lib/ssrfGuard.ts
 *
 * ROADMAP-18 Enterprise-вебхук (2026-09-30) приймає довільний URL від
 * платного клієнта й потім САМ СЕРВЕР робить на нього POST-запит із
 * `scripts/check-alerts.ts` — класичний SSRF-вектор: клієнт міг би
 * вказати внутрішню адресу (http://127.0.0.1/..., хмарний metadata-
 * ендпоінт 169.254.169.254, приватні мережі) і змусити НАШ сервер
 * постукатись туди від нашого імені.
 *
 * Перевірка лише на "https://" рядок (яка вже була в PATCH-роуті) НЕ
 * досить — https-сертифікат можна видати й на приватну IP-адресу чи
 * localhost-домен, і сам протокол нічого не каже про те, КУДИ реально
 * піде запит. Реальний захист — резолвити hostname в IP і перевірити
 * САМЕ resolved-адресу просто перед запитом (не лише при збереженні
 * URL), бо DNS для одного й того ж hostname можна змінити вже ПІСЛЯ
 * того, як адміністратор зберіг "нешкідливий" URL (DNS rebinding).
 */

import dns from "dns/promises";
import net from "net";

function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p))) return true; // не парситься — вважаємо небезпечним
  const [a, b] = parts;
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 (localhost)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local, включно з хмарним metadata 169.254.169.254)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  return false;
}

function isPrivateOrReservedIPv6(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower === "::1") return true; // localhost
  if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // fc00::/7 (unique local)
  if (lower.startsWith("fe80")) return true; // fe80::/10 (link-local)
  if (lower.startsWith("::ffff:")) return isPrivateOrReservedIPv4(lower.slice("::ffff:".length)); // IPv4-mapped
  return false;
}

export type SsrfCheckResult = { safe: true } | { safe: false; reason: string };

/**
 * Резолвить hostname і перевіряє УСІ повернуті адреси (A й AAAA) —
 * якщо хоч одна приватна/зарезервована, відмовляємо повністю, а не
 * лише пропускаємо "перший" результат.
 */
export async function checkUrlNotInternal(rawUrl: string): Promise<SsrfCheckResult> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { safe: false, reason: "Невалідний URL" };
  }
  if (url.protocol !== "https:") {
    return { safe: false, reason: "URL має бути https://" };
  }
  if (url.hostname === "localhost") {
    return { safe: false, reason: "Внутрішня адреса заборонена" };
  }

  let addresses: string[];
  try {
    const records = await dns.lookup(url.hostname, { all: true });
    addresses = records.map((r) => r.address);
  } catch {
    return { safe: false, reason: "Не вдалось розпізнати домен" };
  }

  for (const addr of addresses) {
    const isPrivate = net.isIPv6(addr) ? isPrivateOrReservedIPv6(addr) : isPrivateOrReservedIPv4(addr);
    if (isPrivate) {
      return { safe: false, reason: "URL веде на внутрішню/приватну адресу" };
    }
  }

  return { safe: true };
}
