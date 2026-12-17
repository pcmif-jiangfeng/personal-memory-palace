"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { addMemoryNote } from "@/client/memory-api";
import { LATER_NOTE_MAX_LENGTH } from "@/domain/rules";
import { copy } from "@/i18n/zh-CN";
import { useMemoryVersion } from "./memory-version";

export function LaterNoteComposer({ memoryId, museumId }: { memoryId: string; museumId: string }) {
  const { acknowledge } = useMemoryVersion();
  const router = useRouter();
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const busy = status === "saving";

  async function save() {
    if (busy || !note.trim()) return;
    setStatus("saving");
    try {
      acknowledge(await addMemoryNote(memoryId, note, museumId));
      setNote("");
      setStatus("saved");
      router.refresh();
    } catch {
      setStatus("failed");
    }
  }

  return (
    <form
      className="later-note-composer"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <label className="form-field">
        <span>{copy.management.laterNote}</span>
        <textarea
          id="new-note"
          aria-describedby="note-visibility"
          value={note}
          onChange={(event) => {
            setNote(event.target.value);
            setStatus("idle");
          }}
          readOnly={busy}
          required
          maxLength={LATER_NOTE_MAX_LENGTH}
          rows={3}
          placeholder={copy.management.laterNotePlaceholder}
        />
      </label>
      <p id="note-visibility" className="field-help">
        本馆成员可以看到注记。分享这段记忆时，访客也能读到注记内容。
      </p>
      <button type="submit" className="button-secondary" disabled={busy || !note.trim()}>
        {busy ? copy.management.saving : copy.management.saveNote}
      </button>
      {status === "saved" && <p role="status">注记已保存，原来的故事保持不变。</p>}
      {status === "failed" && (
        <p className="form-error" role="alert">
          暂时无法确认注记是否保存。文字已保留，请先核对注记列表再重试。
        </p>
      )}
    </form>
  );
}
