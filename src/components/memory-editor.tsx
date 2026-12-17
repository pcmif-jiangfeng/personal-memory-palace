"use client";

import { useState, useSyncExternalStore } from "react";
import { parseDraft, type MemoryDraft } from "@/client/memory-draft";
import { MEMORY_STORY_MAX_LENGTH, MEMORY_TITLE_MAX_LENGTH } from "@/domain/rules";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createMemory } from "@/client/memory-api";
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

function DraftEditor({ draftKey, photos, stages, memories, museumId, storyHint }: EditorProps) {
  const router = useRouter();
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
      if (!raw) return { draft: empty, notice: "" };
      const saved = parseDraft(raw);
      if (!saved || !photos.some((p) => p.id === saved.coverPhotoId))
        return { draft: empty, notice: "" };
      return {
        draft: {
          title: saved.title,
          story: saved.story,
          coverPhotoId: saved.coverPhotoId,
          stageId: stages.some((s) => s.id === saved.stageId) ? saved.stageId : null,
          relatedMemoryIds: saved.relatedMemoryIds.filter((id) =>
            memories.some((m) => m.id === id),
          ),
        },
        notice: copy.editor.recoveredDraft,
      };
    } catch {
      return { draft: empty, notice: copy.editor.draftFailed };
    }
  });
  const [draft, setDraft] = useState<MemoryDraft>(initial.draft);
  const [notice, setNotice] = useState<string>(initial.notice);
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

  if (photos.length === 0) {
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
    setSaving(true);
    setError("");
    try {
      const result = await createMemory({
        ...draft,
        photoIds: photos.map((photo) => photo.id),
      });
      clearDraft();
      router.push(memoryMuseumUrl(`/memories/${result.id}`, museumId));
      router.refresh();
    } catch {
      setError(copy.editor.saveFailed);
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
      {notice && (
        <div className="draft-notice">
          <small role="status">{notice}</small>
          <button
            type="button"
            className="text-button"
            disabled={saving}
            onClick={() => {
              if (window.confirm(copy.editor.discardConfirm)) clearDraft();
            }}
          >
            {copy.editor.discardDraft}
          </button>
        </div>
      )}
      <details className="memory-options">
        <summary>{copy.editor.more}</summary>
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
      <button className="button-primary" type="submit" disabled={saving}>
        {saving ? copy.editor.saving : copy.editor.save}
      </button>
    </form>
  );
}
