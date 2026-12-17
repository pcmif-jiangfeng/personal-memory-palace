import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { getDatabase } from "./database.ts";
import { readString } from "./row-readers.ts";
import { withTransaction } from "./transaction.ts";
import {
  LATER_NOTE_MAX_LENGTH,
  MAX_RELATED_MEMORIES,
  MEMORY_STORY_MAX_LENGTH,
  MEMORY_TITLE_MAX_LENGTH,
} from "../domain/rules.ts";
import { DomainError, type DomainErrorCode } from "../domain/errors.ts";
import { ApiError } from "../http/errors.ts";
import { redactMemoryAuditInDatabase, redactObjectAuditInDatabase } from "./audit-content-redaction.ts";

export interface UpdateMemoryDetailsInput {
  eventDate?: string | null;
  version?: number;
  title: string;
  story: string;
  stageId?: string | null;
}

function readIdRow(row: Record<string, unknown>): string {
  return readString(row, "id");
}

export function updateMemoryDetailsInDatabase(
  database: DatabaseSync,
  memoryId: string,
  input: UpdateMemoryDetailsInput,
): void {
  const title = input.title.trim();
  const story = input.story.trim();
  const stageId = input.stageId?.trim() || null;
  if (!title) throw new DomainError("TITLE_REQUIRED");
  if (title.length > MEMORY_TITLE_MAX_LENGTH) throw new DomainError("TITLE_TOO_LONG");
  if (!story) throw new DomainError("STORY_REQUIRED");
  if (story.length > MEMORY_STORY_MAX_LENGTH) throw new DomainError("STORY_TOO_LONG");

  withTransaction(database, () => {
    if (
      !database.prepare("SELECT id FROM memories WHERE id = ? AND trashed_at IS NULL").get(memoryId)
    )
      throw new DomainError("MEMORY_NOT_FOUND");
    if (
      stageId &&
      !database.prepare("SELECT id FROM stages WHERE id = ? AND trashed_at IS NULL").get(stageId)
    )
      throw new DomainError("INVALID_STAGE");

    const result = database
      .prepare(
        `UPDATE memories SET title = ?, story = ?, stage_id = ?,
         event_date = CASE WHEN ? THEN ? ELSE event_date END,
         updated_at = ?, version = version + 1 WHERE id = ? AND (? IS NULL OR version = ?)`,
      )
      .run(title, story, stageId, Number(input.eventDate !== undefined), input.eventDate ?? null,
        new Date().toISOString(), memoryId, input.version ?? null, input.version ?? null);
    if (!result.changes) throw new ApiError("MEMORY_VERSION_CONFLICT", 409);
  });
}

export function updateMemoryDetails(memoryId: string, input: UpdateMemoryDetailsInput): void {
  updateMemoryDetailsInDatabase(getDatabase(), memoryId, input);
}

export function addLaterNote(memoryId: string, content: string, database = getDatabase(), authorUserId: string | null = null) {
  const value = content.trim();
  if (!value) throw new DomainError("NOTE_REQUIRED");
  if (value.length > LATER_NOTE_MAX_LENGTH) throw new DomainError("NOTE_TOO_LONG");
  if (
    !database.prepare("SELECT id FROM memories WHERE id = ? AND trashed_at IS NULL").get(memoryId)
  )
    throw new DomainError("MEMORY_NOT_FOUND");
  const id = randomUUID();
  database
    .prepare("INSERT INTO later_notes (id, memory_id, museum_id, content, created_at, author_user_id) SELECT ?,id,museum_id,?,?,? FROM memories WHERE id=?")
    .run(id, value, new Date().toISOString(), authorUserId, memoryId);
  return id;
}

export function updateMemoryRelations(memoryId: string, relatedMemoryIds: string[]) {
  updateMemoryRelationsInDatabase(getDatabase(), memoryId, relatedMemoryIds);
}

export function updateMemoryRelationsInDatabase(
  database: DatabaseSync,
  memoryId: string,
  relatedMemoryIds: string[],
): void {
  if (
    !database.prepare("SELECT id FROM memories WHERE id = ? AND trashed_at IS NULL").get(memoryId)
  )
    throw new DomainError("MEMORY_NOT_FOUND");
  const ids = [...new Set(relatedMemoryIds)].filter((id) => id !== memoryId);
  if (ids.length > MAX_RELATED_MEMORIES) throw new DomainError("INVALID_RELATIONS");
  if (ids.length) {
    const placeholders = ids.map(() => "?").join(",");
    const valid = database
      .prepare(`SELECT id FROM memories WHERE id IN (${placeholders}) AND trashed_at IS NULL`)
      .all(...ids);
    if (valid.length !== ids.length) throw new DomainError("INVALID_RELATIONS");
  }
  withTransaction(database, () => {
    // Only replace visible relations. Links to trashed memories must survive restoration.
    const previous = new Set(
      database
        .prepare(
          `
      SELECT m.id FROM memory_relations r JOIN memories m
      ON m.id=CASE WHEN r.memory_id=? THEN r.related_memory_id ELSE r.memory_id END
      WHERE (r.memory_id=? OR r.related_memory_id=?) AND m.trashed_at IS NULL
    `,
        )
        .all(memoryId, memoryId, memoryId)
        .map(readIdRow),
    );
    const remove = database.prepare(
      "DELETE FROM memory_relations WHERE memory_id=? AND related_memory_id=?",
    );
    const insert = database.prepare(
      "INSERT INTO memory_relations (memory_id, related_memory_id, created_at) VALUES (?, ?, ?)",
    );
    const bumpPeer = database.prepare("UPDATE memories SET version=version+1 WHERE id=?");
    const now = new Date().toISOString();
    for (const peer of new Set([...previous, ...ids])) {
      if (previous.has(peer) === ids.includes(peer)) continue;
      const pair = [memoryId, peer].sort();
      if (previous.has(peer)) remove.run(...pair);
      else insert.run(...pair, now);
      bumpPeer.run(peer);
    }
    database.prepare("UPDATE memories SET updated_at = ? WHERE id = ?").run(now, memoryId);
  });
}

function mark(database: DatabaseSync, sql: string, id: string, error: DomainErrorCode) {
  const result = database.prepare(sql).run(new Date().toISOString(), id);
  if (!result.changes) throw new DomainError(error);
}
export function trashMemoryInDatabase(database: DatabaseSync, id: string) {
  mark(
    database,
    "UPDATE memories SET trashed_at = ? WHERE id = ? AND trashed_at IS NULL",
    id,
    "MEMORY_NOT_FOUND",
  );
}
export function trashMemory(id: string) {
  trashMemoryInDatabase(getDatabase(), id);
}
export function restoreMemoryInDatabase(database: DatabaseSync, id: string) {
  const result = database
    .prepare("UPDATE memories SET trashed_at = NULL WHERE id = ? AND trashed_at IS NOT NULL")
    .run(id);
  if (!result.changes) throw new DomainError("MEMORY_NOT_FOUND");
}
export function restoreMemory(id: string) {
  restoreMemoryInDatabase(getDatabase(), id);
}
export function trashStageInDatabase(database: DatabaseSync, id: string): void {
  const now = new Date().toISOString();
  withTransaction(database, () => {
    const result = database
      .prepare(
        "UPDATE stages SET trashed_at = ?, updated_at = ? WHERE id = ? AND trashed_at IS NULL",
      )
      .run(now, now, id);
    if (!result.changes) throw new DomainError("STAGE_NOT_FOUND");

    database
      .prepare(
        `
      UPDATE memories
      SET stage_id = NULL,
          version = version + 1,
          is_public = CASE WHEN (SELECT is_public FROM stages WHERE id = ?) = 0 THEN 0 ELSE is_public END,
          updated_at = ?
      WHERE stage_id = ?
    `,
      )
      .run(id, now, id);
  });
}
export function trashStage(id: string) {
  trashStageInDatabase(getDatabase(), id);
}
export function restoreStageInDatabase(database: DatabaseSync, id: string) {
  const result = database
    .prepare("UPDATE stages SET trashed_at = NULL WHERE id = ? AND trashed_at IS NOT NULL")
    .run(id);
  if (!result.changes) throw new DomainError("STAGE_NOT_FOUND");
}
export function restoreStage(id: string) {
  restoreStageInDatabase(getDatabase(), id);
}

// Removing a Memory or Stage never authorizes deleting a library asset.
function checkPhotoJobs(database: DatabaseSync, photoIds: string[]): void {
  const pending = database.prepare(`
    SELECT 1 FROM uploaded_photos p JOIN photo_deletion_jobs j
    ON j.photo_id=p.id OR j.optimized_storage_key=p.optimized_storage_key
      OR j.original_storage_key=p.original_storage_key
    WHERE p.id=? LIMIT 1`);
  for (const id of photoIds) {
    if (pending.get(id)) throw new DomainError("INVALID_PHOTOS");
  }
}

export function permanentlyDeleteMemoryInDatabase(database: DatabaseSync, id: string): void {
  withTransaction(database, () => {
    const memory = database.prepare("SELECT museum_id FROM memories WHERE id=?").get(id);
    if (!memory) throw new DomainError("MEMORY_NOT_FOUND");
    redactMemoryAuditInDatabase(database, typeof memory.museum_id === "string" ? memory.museum_id : null, id);
    const photoIds = database
      .prepare(
        `
      SELECT uploaded_photos.id
      FROM memory_images
      JOIN uploaded_photos
        ON uploaded_photos.optimized_storage_key = memory_images.storage_key
      WHERE memory_images.memory_id = ?
    `,
      )
      .all(id)
      .map(readIdRow);
    const result = database
      .prepare("DELETE FROM memories WHERE id = ? AND trashed_at IS NOT NULL")
      .run(id);
    if (!result.changes) throw new DomainError("MEMORY_NOT_FOUND");
    checkPhotoJobs(database, photoIds);
  });
}

export function permanentlyDeleteMemory(id: string) {
  permanentlyDeleteMemoryInDatabase(getDatabase(), id);
}

export function permanentlyDeleteStageInDatabase(database: DatabaseSync, id: string): void {
  withTransaction(database, () => {
    const stage = database.prepare("SELECT museum_id FROM stages WHERE id=?").get(id);
    if (!stage) throw new DomainError("STAGE_NOT_FOUND");
    redactObjectAuditInDatabase(database, typeof stage.museum_id === "string" ? stage.museum_id : null, "stage", id);
    const photoIds = database
      .prepare(
        `
      SELECT uploaded_photos.id
      FROM stage_covers
      JOIN uploaded_photos
        ON uploaded_photos.optimized_storage_key = stage_covers.storage_key
      WHERE stage_covers.stage_id = ?
    `,
      )
      .all(id)
      .map(readIdRow);
    const result = database
      .prepare("DELETE FROM stages WHERE id = ? AND trashed_at IS NOT NULL")
      .run(id);
    if (!result.changes) throw new DomainError("STAGE_NOT_FOUND");
    checkPhotoJobs(database, photoIds);
  });
}

export function permanentlyDeleteStage(id: string) {
  permanentlyDeleteStageInDatabase(getDatabase(), id);
}
export type TrashItemType = "memory" | "stage";
export type TrashAction = "trash" | "restore" | "permanent";

export interface TrashBatchResult {
  succeededIds: string[];
  failures: Array<{ id: string; error: string }>;
}

export function applyTrashBatchInDatabase(
  database: DatabaseSync,
  type: TrashItemType,
  action: TrashAction,
  ids: string[],
): TrashBatchResult {
  const result: TrashBatchResult = { succeededIds: [], failures: [] };
  const handlers =
    type === "memory"
      ? {
          trash: trashMemoryInDatabase,
          restore: restoreMemoryInDatabase,
          permanent: permanentlyDeleteMemoryInDatabase,
        }
      : {
          trash: trashStageInDatabase,
          restore: restoreStageInDatabase,
          permanent: permanentlyDeleteStageInDatabase,
        };
  for (const id of new Set(ids)) {
    try {
      handlers[action](database, id);
      result.succeededIds.push(id);
    } catch (error) {
      result.failures.push({
        id,
        error: error instanceof DomainError ? error.code : "INTERNAL_ERROR",
      });
    }
  }
  return result;
}

export function applyTrashBatch(type: TrashItemType, action: TrashAction, ids: string[]) {
  return applyTrashBatchInDatabase(getDatabase(), type, action, ids);
}
