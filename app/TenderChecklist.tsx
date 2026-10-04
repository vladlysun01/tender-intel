"use client";

/**
 * app/TenderChecklist.tsx
 *
 * ROADMAP-25 (2026-10-04) — AI TenderCheck: інтерактивний чекліст
 * документів для подачі заявки, з можливістю прикріпити свій файл до
 * кожного пункту. Стан (done/файл) — персональний для КОЖНОГО
 * користувача (одна компанія вже має довідку, інша — ні), не спільний
 * на тендер, звідси tender_checklist_progress замість поля на самому
 * tender_document_analysis.
 *
 * Файли — приватний Supabase Storage bucket "checklist-files", доступ
 * лише власнику (перший сегмент шляху = user_id, RLS policy на
 * storage.objects). Підписаний URL на 60с генерується на кожен клік
 * "Переглянути", не зберігається — bucket приватний навмисно (це
 * конкурентно чутливі документи компанії).
 */

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

const GREEN = "#1F7A4D";
const MUTED = "#87877F";
const LINE = "#E4E3DF";
const RED = "#991B1B";

type ProgressRow = {
  item_text: string;
  done: boolean;
  storage_path: string | null;
  file_name: string | null;
};

export default function TenderChecklist({ tenderId, items }: { tenderId: string; items: string[] }) {
  const [userId, setUserId] = useState<string | null>(null);
  const [progress, setProgress] = useState<Record<string, ProgressRow>>({});
  const [busyItem, setBusyItem] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenderId]);

  async function load() {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    setUserId(user.id);

    const { data } = await supabase
      .from("tender_checklist_progress")
      .select("item_text, done, storage_path, file_name")
      .eq("tender_id", tenderId);

    const byText: Record<string, ProgressRow> = {};
    for (const row of data ?? []) byText[row.item_text] = row as ProgressRow;
    setProgress(byText);
  }

  async function toggleDone(itemText: string) {
    if (!userId) return;
    const current = progress[itemText];
    const nextDone = !current?.done;
    setProgress((prev) => ({ ...prev, [itemText]: { ...prev[itemText], item_text: itemText, done: nextDone, storage_path: prev[itemText]?.storage_path ?? null, file_name: prev[itemText]?.file_name ?? null } }));
    await supabase
      .from("tender_checklist_progress")
      .upsert({ user_id: userId, tender_id: tenderId, item_text: itemText, done: nextDone }, { onConflict: "user_id,tender_id,item_text" });
  }

  async function uploadFile(itemText: string, file: File) {
    if (!userId) return;
    setError(null);
    setBusyItem(itemText);
    try {
      const path = `${userId}/${tenderId}/${Date.now()}-${file.name}`;
      const { error: uploadError } = await supabase.storage.from("checklist-files").upload(path, file);
      if (uploadError) throw uploadError;

      const { error: upsertError } = await supabase.from("tender_checklist_progress").upsert(
        { user_id: userId, tender_id: tenderId, item_text: itemText, storage_path: path, file_name: file.name },
        { onConflict: "user_id,tender_id,item_text" }
      );
      if (upsertError) throw upsertError;

      setProgress((prev) => ({ ...prev, [itemText]: { item_text: itemText, done: prev[itemText]?.done ?? false, storage_path: path, file_name: file.name } }));
    } catch (err: any) {
      setError(err.message ?? "Не вдалось завантажити файл");
    } finally {
      setBusyItem(null);
    }
  }

  async function removeFile(itemText: string) {
    const row = progress[itemText];
    if (!row?.storage_path || !userId) return;
    setBusyItem(itemText);
    await supabase.storage.from("checklist-files").remove([row.storage_path]);
    await supabase
      .from("tender_checklist_progress")
      .upsert({ user_id: userId, tender_id: tenderId, item_text: itemText, storage_path: null, file_name: null }, { onConflict: "user_id,tender_id,item_text" });
    setProgress((prev) => ({ ...prev, [itemText]: { ...prev[itemText], storage_path: null, file_name: null } }));
    setBusyItem(null);
  }

  async function viewFile(storagePath: string) {
    const { data, error: signError } = await supabase.storage.from("checklist-files").createSignedUrl(storagePath, 60);
    if (signError || !data) {
      setError("Не вдалось відкрити файл");
      return;
    }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }

  const doneCount = items.filter((i) => progress[i]?.done).length;

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 8 }}>
        <div style={{ fontSize: 12, color: MUTED, textTransform: "uppercase" }}>Чекліст документів для подачі</div>
        <div style={{ fontSize: 12, color: doneCount === items.length && items.length > 0 ? GREEN : MUTED, fontWeight: 500 }}>
          {doneCount}/{items.length} готово
        </div>
      </div>
      {error && <div style={{ color: RED, fontSize: 12.5, marginBottom: 8 }}>{error}</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {items.map((itemText, i) => {
          const row = progress[itemText];
          const busy = busyItem === itemText;
          return (
            <div
              key={i}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "10px 12px",
                border: `1px solid ${LINE}`,
                borderRadius: 8,
                background: row?.done ? "#F0F9F3" : "white",
              }}
            >
              <input
                type="checkbox"
                checked={!!row?.done}
                onChange={() => toggleDone(itemText)}
                style={{ accentColor: GREEN, width: 16, height: 16, flexShrink: 0, cursor: "pointer" }}
              />
              <div style={{ flex: 1, fontSize: 13.5, lineHeight: 1.4, textDecoration: row?.done ? "line-through" : "none", color: row?.done ? MUTED : "#1C1B1A" }}>
                {itemText}
              </div>
              {row?.file_name ? (
                <div style={{ display: "flex", gap: 6, alignItems: "center", flexShrink: 0 }}>
                  <button
                    onClick={() => viewFile(row.storage_path!)}
                    style={{ background: "none", border: `1px solid ${LINE}`, borderRadius: 6, padding: "4px 10px", fontSize: 11.5, color: GREEN, cursor: "pointer" }}
                    title={row.file_name}
                  >
                    📎 {row.file_name.length > 18 ? row.file_name.slice(0, 18) + "…" : row.file_name}
                  </button>
                  <button
                    onClick={() => removeFile(itemText)}
                    disabled={busy}
                    style={{ background: "none", border: "none", color: MUTED, cursor: "pointer", fontSize: 13 }}
                    title="Прибрати файл"
                  >
                    ✕
                  </button>
                </div>
              ) : (
                <label
                  style={{
                    flexShrink: 0,
                    fontSize: 11.5,
                    color: busy ? MUTED : GREEN,
                    border: `1px solid ${busy ? LINE : GREEN}`,
                    borderRadius: 6,
                    padding: "4px 10px",
                    cursor: busy ? "default" : "pointer",
                  }}
                >
                  {busy ? "Завантажую…" : "+ файл"}
                  <input
                    type="file"
                    disabled={busy}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) uploadFile(itemText, file);
                      e.target.value = "";
                    }}
                    style={{ display: "none" }}
                  />
                </label>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
