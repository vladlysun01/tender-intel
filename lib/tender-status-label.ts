/**
 * lib/tender-status-label.ts
 *
 * Людський опис статусу тендеру/лота для промптів AI-аналізу — знайдено
 * користувачем 2026-09-19: AI аналізував документи тендеру, який уже
 * завершився (подача давно закрита), і не звернув на це увагу, бо
 * промпт передавав тільки назву тендеру, без статусу чи дедлайну.
 * Використовується в analyze-documents і analyze-sale-documents —
 * status_код різний у tenders (крапки: "active.tendering") і sale_lots
 * (підкреслення: "active_tendering"), тому два окремі словники міток,
 * але однакова форма результату.
 */

const TENDER_STATUS_LABELS: Record<string, string> = {
  "active.enquiries": "період уточнень (подача ще не почалась)",
  "active.tendering": "приймання пропозицій (ще відкритий)",
  "active.pre-qualification": "передкваліфікація (подача вже закрита)",
  "active.pre-qualification.stand-still": "передкваліфікація, період оскарження (подача вже закрита)",
  "active.qualification": "кваліфікація переможця (подача вже закрита)",
  "active.awarded": "визначено переможця (подача вже закрита)",
  "active.auction": "аукціон (подача вже закрита)",
  active: "активний",
  complete: "завершено",
  cancelled: "скасовано",
  unsuccessful: "не відбувся (unsuccessful)",
};

const TENDER_OPEN_STATUSES = new Set(["active", "active.enquiries", "active.tendering"]);

export function describeTenderStatus(status: string | null | undefined, deadline: string | null | undefined): string {
  return describe(status, deadline, TENDER_STATUS_LABELS, TENDER_OPEN_STATUSES, "дедлайн подачі пропозицій");
}

const SALE_LOT_STATUS_LABELS: Record<string, string> = {
  active_tendering: "приймання заявок (ще відкритий)",
  active_qualification: "кваліфікація учасників (подача вже закрита)",
  active_awarded: "визначено переможця (подача вже закрита)",
  pending_payment: "очікує оплати переможцем (подача вже закрита)",
  complete: "завершено",
  cancelled: "скасовано",
  unsuccessful: "не відбувся (unsuccessful)",
};

const SALE_LOT_OPEN_STATUSES = new Set(["active_tendering"]);

export function describeSaleLotStatus(status: string | null | undefined, periodEnd: string | null | undefined): string {
  return describe(status, periodEnd, SALE_LOT_STATUS_LABELS, SALE_LOT_OPEN_STATUSES, "дедлайн прийому заявок");
}

function describe(
  status: string | null | undefined,
  deadlineIso: string | null | undefined,
  labels: Record<string, string>,
  openStatuses: Set<string>,
  deadlineNoun: string
): string {
  const label = (status && labels[status]) || status || "невідомий";
  const isOpenByStatus = !!status && openStatuses.has(status);

  let deadlineNote = "";
  if (deadlineIso) {
    const deadline = new Date(deadlineIso);
    if (!Number.isNaN(deadline.getTime())) {
      const passed = deadline.getTime() < Date.now();
      const formatted = deadline.toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric" });
      deadlineNote = ` ${deadlineNoun}: ${formatted}${passed ? " — ВЖЕ МИНУВ" : ""}.`;
    }
  }

  const closedWarning = !isOpenByStatus ? " УВАГА: подача пропозицій уже закрита, це не діючий тендер/лот для подачі заявки." : "";

  return `${label}.${deadlineNote}${closedWarning}`;
}
