import type { DatabaseSync } from "node:sqlite";
import type { MemorySummary } from "../domain/models.ts";
import { museumVisitTokenPattern } from "../domain/museum-visit.ts";
import { isPhotoMediaAvailable } from "./photo-access.ts";
import { readString } from "./row-readers.ts";
import {
  findMemoryDetailsInDatabase,
  listMemorySummariesInMuseumInDatabase,
  galleryOverview,
  galleryPageSize,
} from "./memory-repository.ts";
import { isPublicImageAccessibleInDatabase, publicMemoryPredicate } from "./publication-repository.ts";

export function readMuseumVisitInDatabase(db: DatabaseSync, token: string) {
  if (!museumVisitTokenPattern.test(token)) return null;
  const row = db
    .prepare("SELECT id,name,description FROM museums WHERE visit_token=? AND status='active'")
    .get(token);
  return row
    ? {
        id: readString(row, "id"),
        name: readString(row, "name"),
        description: readString(row, "description"),
      }
    : null;
}

// Exhibition content must not carry account identifiers or private member attribution.
function withoutMemberIdentity<
  T extends Pick<
    MemorySummary,
    "createdByUserId" | "lastEditedByUserId" | "createdByDisplayName" | "lastEditedByDisplayName"
  >,
>(item: T): T {
  return {
    ...item,
    createdByUserId: null,
    lastEditedByUserId: null,
    createdByDisplayName: null,
    lastEditedByDisplayName: null,
  };
}

export function listMuseumVisitContentInDatabase(
  db: DatabaseSync,
  token: string,
  query = "",
  offset = 0,
  stageId?: string,
) {
  const museum = readMuseumVisitInDatabase(db, token);
  if (!museum) return null;
  const rows = listMemorySummariesInMuseumInDatabase(db, museum.id, false, query, {
    publicOnly: true,
    offset,
    stageId,
  });
  const { stages, recallMemoryIds } = galleryOverview(db, museum.id, true);
  return {
    museum,
    memories: rows.slice(0, galleryPageSize).map(withoutMemberIdentity),
    hasNext: rows.length > galleryPageSize,
    stages: stages.map(withoutMemberIdentity),
    recallMemoryIds,
  };
}

export function readMuseumVisitMemoryInDatabase(db: DatabaseSync, token: string, memoryId: string) {
  const museum = readMuseumVisitInDatabase(db, token);
  if (!museum) return null;
  const memory = findMemoryDetailsInDatabase(db, memoryId, true, museum.id);
  return memory
    ? {
        ...withoutMemberIdentity(memory),
        relatedMemories: memory.relatedMemories.map(withoutMemberIdentity),
        laterNotes: memory.laterNotes.map((note) => ({
          ...note,
          authorUserId: null,
          authorDisplayName: null,
        })),
      }
    : null;
}

export function recallMuseumVisitInDatabase(db: DatabaseSync, token: string) {
  const museum = readMuseumVisitInDatabase(db, token);
  if (!museum) return null;
  const memory = db.prepare(
    `SELECT memories.id, memories.title, substr(memories.story, 1, 240) AS story
       FROM memories LEFT JOIN stages ON stages.id=memories.stage_id AND stages.museum_id=memories.museum_id
       WHERE memories.museum_id=? AND ${publicMemoryPredicate}
       ORDER BY random() LIMIT 1`,
  ).get(museum.id);
  return {memory: memory ?? null};
}

export function canReadMuseumVisitImageInDatabase(db: DatabaseSync, token: string, key: string) {
  const museum = readMuseumVisitInDatabase(db, token);
  if (!museum || !isPhotoMediaAvailable(db, key)) return false;
  return (
    Boolean(
      db
        .prepare(
          "SELECT 1 FROM uploaded_photos WHERE museum_id=? AND optimized_storage_key=? AND trashed_at IS NULL",
        )
        .get(museum.id, key),
    ) && isPublicImageAccessibleInDatabase(db, key)
  );
}
