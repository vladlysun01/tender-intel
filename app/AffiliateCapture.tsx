"use client";

/**
 * app/AffiliateCapture.tsx
 *
 * Захоплює ?aff=CODE у cookie ti_aff (90 днів) — на відміну від peer-
 * реферальної cookie ti_ref (app/page.tsx), яка ставиться ЛИШЕ на
 * головній, цей компонент змонтовано в кореневому layout (app/layout.tsx),
 * тож партнерські посилання працюють з будь-якої сторінки сайту
 * (/pricing, /for/construction, блог консультанта веде прямо на статтю
 * тощо) — зовнішні партнери не контролюють, на яку сторінку лінкують.
 *
 * 90 днів, не 30 (як у ti_ref) — B2B-цикл рішення довший за "друг
 * покликав друга": людина могла побачити рекомендацію консультанта чи
 * пройти курс із Prozorro задовго до того, як реально зареєструється.
 */

import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";

function Capture() {
  const searchParams = useSearchParams();
  useEffect(() => {
    const aff = searchParams.get("aff");
    if (aff) {
      document.cookie = `ti_aff=${encodeURIComponent(aff)}; path=/; max-age=${60 * 60 * 24 * 90}`;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);
  return null;
}

export default function AffiliateCapture() {
  return (
    <Suspense fallback={null}>
      <Capture />
    </Suspense>
  );
}
