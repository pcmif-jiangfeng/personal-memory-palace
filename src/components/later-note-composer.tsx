"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { addMemoryNote } from "@/client/memory-api";
import { noteDraftKey } from "@/client/memory-draft";
import { LATER_NOTE_MAX_LENGTH } from "@/domain/rules";
import { copy } from "@/i18n/zh-CN";
import { useMemoryVersion } from "./memory-version";
import { useDraftHydration } from "./use-draft-hydration";

type NoteScope = { userId: string; museumId: string; memoryId: string };

export function LaterNoteComposer(props: NoteScope) {
  const hydrated = useDraftHydration();
  const draftKey = noteDraftKey(props.userId, props.museumId, props.memoryId);
  return hydrated ? <NoteForm key={draftKey} {...props} draftKey={draftKey} /> : null;
}

function NoteForm({ memoryId, museumId, draftKey }: NoteScope & { draftKey: string }) {
  const { acknowledge } = useMemoryVersion();
  const router = useRouter();
  const [note, setNote] = useState(() => {
    try {
      return sessionStorage.getItem(draftKey) ?? "";
    } catch {
      return "";
    }
  });
  const [notice, setNotice] = useState(note ? "已恢复此标签页中未提交的注记。" : "");
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const busy = status === "saving";

  function edit(value: string) {
    setNote(value);
    setStatus("idle");
    try {
      if (value.trim()) sessionStorage.setItem(draftKey, value);
      else sessionStorage.removeItem(draftKey);
      setNotice(value.trim() ? "已暂存在此标签页，尚未提交。" : "");
    } catch {
      setNotice("浏览器无法更新暂存内容，请在离开前保留文字。");
    }
  }

  async function save() {
    if (busy || !note.trim()) return;
    setStatus("saving");
    try {
      acknowledge(await addMemoryNote(memoryId, note, museumId));
      try {
        // The same tab may already have reopened this memory and started a different note.
        if (sessionStorage.getItem(draftKey) === note) sessionStorage.removeItem(draftKey);
        setNotice("");
      } catch {
        setNotice("无法清理此标签页的暂存内容，请勿重复提交。");
      }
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
          onChange={(event) => edit(event.target.value)}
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
      <div className="draft-notice">
        <button type="submit" className="button-secondary" disabled={busy || !note.trim()}>
          {busy ? copy.management.saving : copy.management.saveNote}
        </button>
        {notice && <small>{notice}</small>}
      </div>
      {status === "saved" && <p role="status">注记已保存，原来的故事保持不变。</p>}
      {status === "failed" && (
        <p className="form-error" role="alert">
          暂时无法确认注记是否保存。文字已保留，请先核对注记列表再重试。
        </p>
      )}
    </form>
  );
}
