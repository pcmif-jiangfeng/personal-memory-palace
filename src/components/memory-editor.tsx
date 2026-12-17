"use client";

import { useState, useSyncExternalStore } from "react";
import { parseDraft, type MemoryDraft } from "@/client/memory-draft";
import { MEMORY_STORY_MAX_LENGTH, MEMORY_TITLE_MAX_LENGTH } from "@/domain/rules";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createMemory } from "@/client/memory-api";
import { markMemorySaved } from "./memory-saved-notice";
import { MemoryDateField } from "./memory-date-field";
import { ClientApiError, requestJson } from "@/client/http-client";
import type { readDraft } from "@/data/memory-drafts";
import { memoryMuseumUrl } from "@/client/memory-museum-url";
import type { MemorySummary, Stage } from "@/domain/models";
import { copy } from "@/i18n/zh-CN";
import { imageVariantUrl } from "@/components/image-variant-url";

interface EditorPhoto {
  id: string;
  name: string;
  src: string;
}

interface EditorProps {
  authorId: string;
  saved: ReturnType<typeof readDraft>;
  storyHint?: string;
  draftKey: string;
  photos: EditorPhoto[];
  stages: Stage[];
  memories: Pick<MemorySummary, "id" | "title">[];
  museumId: string;
}

const subscribe = () => () => {};

export function MemoryEditor(props: EditorProps) {
  // Wait for browser storage before accepting input so recovery cannot replace new typing.
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  return hydrated ? <DraftEditor {...props} /> : <p>{copy.editor.loading}</p>;
}

function DraftEditor({
  authorId,
  draftKey,
  photos,
  stages,
  memories,
  museumId,
  storyHint,
  saved,
}: EditorProps) {
  const router = useRouter();
  const ref = saved ? { draftId: saved.id, draftVersion: saved.version } : {};
  const missingPhotos = !!saved && photos.length !== saved.content.photoIds.length;
  const empty: MemoryDraft = {
    title: "",
    story: "",
    stageId: null,
    coverPhotoId: photos[0]?.id ?? "",
    relatedMemoryIds: [],
  };
  const [initial] = useState(() => {
    try {
      const raw = sessionStorage.getItem(draftKey);
      return raw ? parseDraft(raw) : null;
    } catch {
      return null;
    }
  });
  const [draft, setDraft] = useState<MemoryDraft>(() => {
    const source = initial ?? saved?.content;
    if (!source) return empty;
    return {
      title: source.title,
      story: source.story,
      eventDate: source.eventDate ?? null,
      coverPhotoId: photos.some((p) => p.id === source.coverPhotoId)
        ? source.coverPhotoId
        : empty.coverPhotoId,
      stageId: stages.some((s) => s.id === source.stageId) ? (source.stageId ?? null) : null,
      relatedMemoryIds: (source.relatedMemoryIds ?? []).filter((id) =>
        memories.some((m) => m.id === id),
      ),
    };
  });
  const [notice, setNotice] = useState<string>(
    initial ? copy.editor.recoveredDraft : saved ? "私人草稿已保存在账号中，仅自己可见。" : "",
  );
  const { coverPhotoId, relatedMemoryIds } = draft;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function update(change: Partial<MemoryDraft>) {
    const next = { ...draft, ...change };
    setDraft(next);
    try {
      sessionStorage.setItem(draftKey, JSON.stringify(next));
      setNotice(copy.editor.savedDraft);
    } catch {
      setNotice(copy.editor.draftFailed);
    }
  }

  function clearDraft() {
    try {
      sessionStorage.removeItem(draftKey);
      setDraft(empty);
      setNotice("");
    } catch {
      setNotice(copy.editor.draftFailed);
    }
  }

  async function persistDraft(remove = false) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      const id = await requestJson(
        memoryMuseumUrl("/api/memory-drafts", museumId),
        {
          method: remove ? "DELETE" : "POST",
          headers: { "Content-Type": "application/json", "X-Expected-Author": authorId },
          body: JSON.stringify(
            remove ? ref : { ...draft, ...ref, photoIds: photos.map((photo) => photo.id) },
          ),
        },
        (payload) => {
          if (remove) return null;
          if (
            !payload ||
            typeof payload !== "object" ||
            !("id" in payload) ||
            typeof payload.id !== "string"
          )
            throw new Error();
          return payload.id;
        },
      );
      clearDraft();
      window.location.replace(
        memoryMuseumUrl(id ? `/memories/new?draft=${encodeURIComponent(id)}` : "/", museumId),
      );
    } catch (err) {
      setSaving(false);
      setError(draftError(err, "草稿操作失败，请稍后重试。"));
    }
  }

  function draftError(err: unknown, fallback: string) {
    if (err instanceof ClientApiError && err.code === "INVALID_EVENT_DATE")
      return "请检查发生日期，或将日期留空。";
    if (err instanceof ClientApiError && err.code === "ACCOUNT_CHANGED")
      return "当前登录账号已切换。请先复制文字，切回原账号后再保存。";
    if (err instanceof ClientApiError && err.code === "DRAFT_CONFLICT")
      return "草稿已在别处更新或删除。你的输入仍在，请先复制文字，再从首页打开最新草稿。";
    if (err instanceof ClientApiError && err.code === "DRAFT_LIMIT")
      return "这个博物馆里已有 20 份私人草稿。请先完成或删除一份。";
    return fallback;
  }

  if (photos.length === 0 && !saved) {
    return (
      <div className="empty-state">
        <p>{copy.editor.noPhotos}</p>
        <Link className="text-link" href={memoryMuseumUrl("/workspace", museumId)}>
          {copy.editor.backToWorkspace}
        </Link>
      </div>
    );
  }

  function toggleRelated(id: string) {
    update({
      relatedMemoryIds: relatedMemoryIds.includes(id)
        ? relatedMemoryIds.filter((other) => other !== id)
        : [...relatedMemoryIds, id],
    });
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || missingPhotos) return;
    setSaving(true);
    setError("");
    try {
      const result = await createMemory(
        {
          ...draft,
          ...ref,
          photoIds: photos.map((photo) => photo.id),
        },
        authorId,
      );
      clearDraft();
      markMemorySaved(authorId, museumId, result.id);
      router.push(memoryMuseumUrl(`/memories/${result.id}`, museumId));
      router.refresh();
    } catch (err) {
      setError(draftError(err, copy.editor.saveFailed));
      setSaving(false);
    }
  }

  return (
    <form className="memory-form" onSubmit={submit}>
      <fieldset disabled={saving}>
        <legend>{copy.editor.photos}</legend>
        <p className="field-help">{copy.editor.cover}</p>
        <div className="editor-photo-grid">
          {photos.map((photo) => (
            <label
              key={photo.id}
              className={`editor-photo${coverPhotoId === photo.id ? " is-cover" : ""}`}
            >
              <img src={imageVariantUrl(photo.src)} alt={photo.name} />
              <span>
                <input
                  type="radio"
                  name="cover"
                  value={photo.id}
                  checked={coverPhotoId === photo.id}
                  onChange={() => update({ coverPhotoId: photo.id })}
                />
                {copy.editor.cover}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="form-field">
        <span>{copy.editor.memoryTitle}</span>
        <input
          name="title"
          required
          maxLength={MEMORY_TITLE_MAX_LENGTH}
          disabled={saving}
          value={draft.title}
          onChange={(event) => update({ title: event.target.value })}
        />
      </label>
      <label className="form-field">
        <span>{copy.editor.story}</span>
        <small>{storyHint ?? copy.editor.storyHint}</small>
        <textarea
          name="story"
          required
          rows={4}
          maxLength={MEMORY_STORY_MAX_LENGTH}
          disabled={saving}
          placeholder={copy.editor.storyPlaceholder}
          value={draft.story}
          onChange={(event) => update({ story: event.target.value })}
        />
      </label>
      {missingPhotos && (
        <p role="alert" className="form-error">
          草稿中的照片已被移除。请恢复照片后重新打开，或复制文字后重新选图。
        </p>
      )}
      {(notice || saved) && (
        <div className="draft-notice">
          <small role="status">{notice}</small>
          <button
            type="button"
            className="text-button"
            disabled={saving}
            onClick={() => {
              if (saved) {
                if (window.confirm("删除账号中的这份私人草稿和当前修改？照片将保留。"))
                  void persistDraft(true);
              } else if (window.confirm(copy.editor.discardConfirm)) clearDraft();
            }}
          >
            {saved ? "删除私人草稿" : copy.editor.discardDraft}
          </button>
        </div>
      )}
      <details className="memory-options">
        <summary>{copy.editor.more}</summary>
        <MemoryDateField
          value={draft.eventDate}
          disabled={saving}
          onChange={(eventDate) => update({ eventDate })}
        />
        <label className="form-field">
          <span>{copy.editor.stage}</span>
          <select
            name="stageId"
            disabled={saving}
            value={draft.stageId ?? ""}
            onChange={(event) => update({ stageId: event.target.value || null })}
          >
            <option value="">{copy.editor.uncategorized}</option>
            {stages.map((stage) => (
              <option key={stage.id} value={stage.id}>
                {stage.title}
              </option>
            ))}
          </select>
          <small>
            <Link href={memoryMuseumUrl("/stages", museumId)} target="_blank">
              {copy.editor.manageStages}
            </Link>{" "}
            {copy.editor.manageStagesHint}
          </small>
        </label>
        <fieldset disabled={saving}>
          <legend>{copy.editor.related}</legend>
          {memories.length === 0 ? (
            <p className="field-help">{copy.editor.noRelated}</p>
          ) : (
            <div className="relation-list">
              {memories.map((memory) => (
                <label key={memory.id} className="check-row">
                  <input
                    type="checkbox"
                    checked={relatedMemoryIds.includes(memory.id)}
                    onChange={() => toggleRelated(memory.id)}
                  />
                  {memory.title}
                </label>
              ))}
            </div>
          )}
        </fieldset>
      </details>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="draft-notice">
        <button className="button-primary" type="submit" disabled={saving || missingPhotos}>
          {saving ? copy.editor.saving : copy.editor.save}
        </button>
        <button
          type="button"
          className="button-secondary"
          disabled={saving || missingPhotos || !(draft.title.trim() || draft.story.trim())}
          onClick={() => void persistDraft()}
        >
          {saved ? "更新私人草稿" : "保存私人草稿"}
        </button>
        <small>私人草稿只同步给自己，照片仍沿用馆内权限。保存 Memory 后，本馆成员可见。</small>
      </div>
    </form>
  );
}
