import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { CreateMemoryInput } from "./memory-write-repository.ts";
import { requireMuseumAccessInDatabase } from "./museum-access.ts";
import { ApiError } from "../http/errors.ts";
import { withTransaction } from "./transaction.ts";
import { readNullableString, readNumber, readString } from "./row-readers.ts";

type Author = { userId: string; museumId: string };
export type DraftRef = { id: string; version: number };

function author(db: DatabaseSync, scope: Author) {
  if (requireMuseumAccessInDatabase(db, scope.userId, scope.museumId).status !== "active")
    throw new ApiError("MUSEUM_NOT_FOUND", 404);
  return [scope.museumId, scope.userId];
}

export function listDrafts(db: DatabaseSync, scope: Author) {
  return db
    .prepare(
      `SELECT d.id, json_extract(d.content,'$.title') AS title,
        json_array_length(d.content,'$.photoIds') AS count, p.optimized_storage_key AS cover
       FROM memory_drafts d
       LEFT JOIN uploaded_photos p ON p.id = json_extract(d.content,'$.coverPhotoId')
         AND p.museum_id = d.museum_id AND p.trashed_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM photo_deletion_jobs WHERE photo_id = p.id)
       WHERE d.museum_id=? AND d.user_id=? ORDER BY d.updated_at DESC, d.id DESC LIMIT 20`,
    )
    .all(...author(db, scope))
    .map((row) => ({
      id: readString(row, "id"),
      title: readString(row, "title"),
      count: readNumber(row, "count"),
      coverKey: readNullableString(row, "cover"),
    }));
}

export function readDraft(db: DatabaseSync, scope: Author, id: string) {
  const row = db
    .prepare("SELECT content,version FROM memory_drafts WHERE museum_id=? AND user_id=? AND id=?")
    .get(...author(db, scope), id);
  if (!row) return null;
  return {
    id,
    version: readNumber(row, "version"),
    content: JSON.parse(readString(row, "content")) as CreateMemoryInput,
  };
}

export function saveDraft(
  db: DatabaseSync,
  scope: Author,
  input: CreateMemoryInput,
  ref?: DraftRef,
) {
  return withTransaction(db, () => {
    const args = author(db, scope);
    if (!input.title.trim() && !input.story.trim()) throw new ApiError("EMPTY_DRAFT", 400);
    if (!input.photoIds.includes(input.coverPhotoId)) throw new ApiError("INVALID_COVER", 400);
    const placeholders = input.photoIds.map(() => "?").join(",");
    const photos = db
      .prepare(
        `SELECT COUNT(*) AS n FROM uploaded_photos WHERE museum_id=? AND trashed_at IS NULL AND id IN (${placeholders})`,
      )
      .get(scope.museumId, ...input.photoIds);
    if (photos?.n !== input.photoIds.length) throw new ApiError("INVALID_PHOTOS", 400);
    if (
      input.stageId &&
      !db
        .prepare("SELECT 1 FROM stages WHERE museum_id=? AND trashed_at IS NULL AND id=?")
        .get(scope.museumId, input.stageId)
    )
      throw new ApiError("INVALID_STAGE", 400);
    const related = input.relatedMemoryIds ?? [];
    if (related.length) {
      const matches = db
        .prepare(
          `SELECT COUNT(*) AS n FROM memories WHERE museum_id=? AND trashed_at IS NULL AND id IN (${related.map(() => "?").join(",")})`,
        )
        .get(scope.museumId, ...related);
      if (matches?.n !== related.length) throw new ApiError("INVALID_RELATIONS", 400);
    }
    const content = JSON.stringify(input);
    const now = new Date().toISOString();
    if (ref) {
      const result = db
        .prepare(
          `UPDATE memory_drafts SET content=?, updated_at=?, version=version+1
        WHERE museum_id=? AND user_id=? AND id=? AND version=?`,
        )
        .run(content, now, ...args, ref.id, ref.version);
      if (!result.changes) throw new ApiError("DRAFT_CONFLICT", 409);
      return { id: ref.id, version: ref.version + 1 };
    }
    const count = db
      .prepare("SELECT count(*) AS n FROM memory_drafts WHERE museum_id=? AND user_id=?")
      .get(...args);
    if (count && readNumber(count, "n") >= 20) throw new ApiError("DRAFT_LIMIT", 409);
    const id = randomUUID();
    db.prepare(
      "INSERT INTO memory_drafts(id,museum_id,user_id,content,updated_at) VALUES (?,?,?,?,?)",
    ).run(id, ...args, content, now);
    return { id, version: 1 };
  });
}

export function deleteDraft(db: DatabaseSync, scope: Author, ref: DraftRef) {
  const result = db
    .prepare("DELETE FROM memory_drafts WHERE museum_id=? AND user_id=? AND id=? AND version=?")
    .run(...author(db, scope), ref.id, ref.version);
  if (!result.changes) throw new ApiError("DRAFT_CONFLICT", 409);
}
