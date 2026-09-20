"use client";

/**
 * app/DigestButton.tsx
 *
 * "Додати в тижневий дайджест" — окремо від ⭐ (Pipeline, канбан-воронка
 * заявок) і 🔔 Стежити (авто-алерти про нову активність компанії). Це
 * власноруч зібраний список "переглянути пізніше" з нотатками, який
 * з'являється в /account окремим блоком (DigestSection) — за проханням
 * користувача 2026-09-19.
 *
 * Додає одразу як персональний item (team_id: null) — поділитись з
 * командою можна вже з самого блоку дайджесту в /account, той самий
 * патерн, що в Pipeline (app/(app)/pipeline/page.tsx toggleShareWithTeam).
 */

import { useState } from "react";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const LINE = "#E4E3DF";
const MUTED = "#87877F";

export type DigestEntityType = "tender" | "sale_lot" | "company";

export default function DigestButton({
  entityType,
  entityId,
  size = "default",
}: {
  entityType: DigestEntityType;
  entityId: string;
  size?: "default" | "compact";
}) {
  const [state, setState] = useState<"idle" | "saving" | "added" | "error">("idle");

  async function add(e: React.MouseEvent) {
    e.stopPropagation();
    e.preventDefault();
    if (state === "saving" || state === "added") return;
    setState("saving");
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setState("error");
      return;
    }
    const { error } = await supabase.from("digest_items").insert({
      user_id: user.id,
      entity_type: entityType,
      entity_id: entityId,
    });
    setState(error ? "error" : "added");
  }

  const padding = size === "compact" ? "6px 12px" : "10px 18px";
  const fontSize = size === "compact" ? 12.5 : 13.5;

  return (
    <button
      onClick={add}
      disabled={state === "saving" || state === "added"}
      title="Додати в тижневий дайджест — окремий блок у Кабінеті з нотатками"
      style={{
        padding,
        fontSize,
        borderRadius: 100,
        border: `1px solid ${state === "added" ? GREEN : LINE}`,
        background: state === "added" ? "#EFF9F3" : "white",
        color: state === "added" ? GREEN : "#1C1B1A",
        cursor: state === "saving" || state === "added" ? "default" : "pointer",
        whiteSpace: "nowrap",
      }}
    >
      {state === "added" ? "✓ У дайджесті" : state === "saving" ? "…" : state === "error" ? "Помилка, ще раз?" : "📋 У дайджест"}
    </button>
  );
}
