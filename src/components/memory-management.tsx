"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { memoryMuseumUrl } from "@/client/memory-museum-url";
import { ClientApiError } from "@/client/http-client";
import {
  addMemoryNote,
  setMemoryPublic,
  trashMemory,
  updateMemoryDetails,
  updateMemoryRelations,
} from "@/client/memory-api";
import type { WorkspacePhotoView } from "@/contracts/photo";
import type { LaterNote, MemoryDetails, MemorySummary, Stage } from "@/domain/models";
import { MemoryDateField } from "./memory-date-field";
import { LaterNoteControls } from "@/components/later-note-controls";
import { ShareManager } from "@/components/share-manager";
import { copy } from "@/i18n/zh-CN";
import { MemoryExhibitManager, type ExhibitPhotoView } from "@/components/memory-exhibit-manager";

export function MemoryManagement({
  memory,
  candidates,
  stages,
  exhibits,
  libraryPhotos,
  libraryNextCursor,
  museumId,
  canManagePublication,
  currentUserId,
  trashedNotes,
}: {
  memory: MemoryDetails;
  candidates: Pick<MemorySummary, "id" | "title">[];
  stages: Stage[];
  exhibits: ExhibitPhotoView[];
  libraryPhotos: WorkspacePhotoView[];
  libraryNextCursor: string | null;
  museumId: string;
  canManagePublication: boolean;
  currentUserId: string;
  trashedNotes: LaterNote[];
}) {
  const router = useRouter();
  const [title, setTitle] = useState(memory.title);
  const [story, setStory] = useState(memory.story);
  const [eventDate, setEventDate] = useState(memory.eventDate ?? null);
  const [stageId, setStageId] = useState(memory.stageId ?? "");
  // The draft keeps its loaded version even if another control refreshes the page data.
  const [draftVersion, setDraftVersion] = useState(memory.version);
  const versionRef = useRef(memory.version);
  function acknowledge(version: number) {
    // Never skip unseen changes from a different tab, even after a successful append.
    if (version !== versionRef.current + 1) return;
    versionRef.current = version;
    setDraftVersion(version);
  }
  const [note, setNote] = useState("");
  const [related, setRelated] = useState<string[]>(
    memory.relatedMemories?.map((item) => item.id) ?? [],
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function send(request: () => Promise<void>, successMessage = ""): Promise<boolean> {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      await request();
      setMessage(successMessage);
      router.refresh();
      return true;
    } catch (error) {
      setError(
        error instanceof ClientApiError && error.code === "MEMORY_VERSION_CONFLICT"
          ? copy.management.conflict
          : copy.management.failed,
      );
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="memory-management">
        {canManagePublication ? (
          <section className="publication-control">
            <h3>展出标记</h3>
            <p>{memory.isPublic ? copy.publication.public : copy.publication.private}</p>
            <p className="field-help">{copy.publication.memoryHint}</p>
            {memory.stageId &&
            stages.find((stage) => stage.id === memory.stageId)?.isPublic === false ? (
              <p className="field-help">
                所属章节尚未标记展出；这不改变本馆成员权限或独立分享链接。
              </p>
            ) : null}
            <button
              className="button-secondary"
              type="button"
              disabled={busy}
              onClick={() =>
                void send(
                  async () => acknowledge(await setMemoryPublic(memory.id, !memory.isPublic)),
                  copy.publication.saved,
                )
              }
            >
              {memory.isPublic ? copy.publication.hide : copy.publication.publish}
            </button>
          </section>
        ) : null}
        <p className="field-help">{copy.management.shareEditWarning}</p>
        <details className="relation-editor memory-details-editor" open>
          <summary>{copy.management.editDetails}</summary>
          <form
            className="memory-details-form"
            onSubmit={(event) => {
              event.preventDefault();
              void send(
                async () =>
                  acknowledge(
                    await updateMemoryDetails(memory.id, {
                      title,
                      story,
                      eventDate,
                      stageId: stageId || null,
                      version: draftVersion,
                    }),
                  ),
                copy.management.saved,
              );
            }}
          >
            <label className="form-field">
              <span>{copy.editor.memoryTitle}</span>
              <input
                name="title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                required
                maxLength={120}
              />
            </label>
            <label className="form-field">
              <span>{copy.management.originalStory}</span>
              <textarea
                value={story}
                onChange={(event) => setStory(event.target.value)}
                required
                rows={8}
              />
            </label>
            <MemoryDateField value={eventDate} onChange={setEventDate} />
            <label className="form-field">
              <span>{copy.editor.stage}</span>
              <select value={stageId} onChange={(event) => setStageId(event.target.value)}>
                <option value="">{copy.editor.uncategorized}</option>
                {stages.map((stage) => (
                  <option key={stage.id} value={stage.id}>
                    {stage.title}
                  </option>
                ))}
              </select>
              <small>
                <Link href={memoryMuseumUrl("/stages", museumId)} target="_blank">
                  {copy.management.manageStages}
                </Link>{" "}
                {copy.management.manageStagesHint}
              </small>
            </label>
            <button className="button-secondary" type="submit" disabled={busy}>
              {busy ? copy.management.saving : copy.management.saveDetails}
            </button>
          </form>
        </details>

        <MemoryExhibitManager
          key={memory.id}
          memoryId={memory.id}
          initialVersion={memory.version}
          savedVersion={draftVersion}
          versionRef={versionRef}
          onSaved={acknowledge}
          museumId={museumId}
          exhibits={exhibits}
          libraryPhotos={libraryPhotos}
          initialNextCursor={libraryNextCursor}
          stages={stages.map((stage) => ({ id: stage.id, title: stage.title }))}
        />

        {message ? (
          <p className="memory-management-message" role="status">
            {message}
          </p>
        ) : null}
        {error ? (
          <p className="form-error memory-management-message" role="alert">
            {error}
            {error === copy.management.conflict ? (
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  if (window.confirm(copy.management.reloadConfirm)) window.location.reload();
                }}
              >
                {copy.management.reloadLatest}
              </button>
            ) : null}
          </p>
        ) : null}

        <section className="relation-editor">
          <h3>注记管理与回收站</h3>
          {[...memory.laterNotes, ...trashedNotes].map((note) => (
            <LaterNoteControls
              key={note.id}
              note={note}
              museumId={museumId}
              isAuthor={note.authorUserId === currentUserId}
              isOwner={canManagePublication}
              onSaved={acknowledge}
            />
          ))}
        </section>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void (async () => {
              if (await send(async () => acknowledge(await addMemoryNote(memory.id, note))))
                setNote("");
            })();
          }}
        >
          <label className="form-field">
            <span>{copy.management.laterNote}</span>
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={4}
              placeholder={copy.management.laterNotePlaceholder}
            />
          </label>
          <button className="button-secondary" disabled={busy || !note.trim()}>
            {copy.management.saveNote}
          </button>
        </form>
        <details className="relation-editor">
          <summary>{copy.management.editRelations}</summary>
          <div className="relation-list">
            {candidates
              .filter((item) => item.id !== memory.id)
              .map((item) => (
                <label className="check-row" key={item.id}>
                  <input
                    type="checkbox"
                    checked={related.includes(item.id)}
                    onChange={() =>
                      setRelated((items) =>
                        items.includes(item.id)
                          ? items.filter((id) => id !== item.id)
                          : [...items, item.id],
                      )
                    }
                  />
                  {item.title}
                </label>
              ))}
          </div>
          <button
            className="button-secondary"
            disabled={busy}
            onClick={() =>
              void send(async () => {
                acknowledge(await updateMemoryRelations(memory.id, related, draftVersion));
              })
            }
          >
            {copy.management.saveRelations}
          </button>
        </details>
        <button
          className="text-button danger"
          disabled={busy}
          onClick={() => {
            if (window.confirm(copy.management.trashConfirm))
              void send(() => trashMemory(memory.id));
          }}
        >
          {copy.management.trash}
        </button>
      </div>
      {canManagePublication ? (
        <ShareManager memoryId={memory.id} museumId={museumId} onSaved={acknowledge} />
      ) : null}
    </>
  );
}
