import type { DatabaseSync } from "node:sqlite";
import type { MemorySummary } from "../domain/models.ts";
import { museumVisitTokenPattern } from "../domain/museum-visit.ts";
import { isPhotoMediaAvailable } from "./photo-access.ts";
import { readString } from "./row-readers.ts";
import {
  findMemoryDetailsInDatabase,
  listMemorySummariesInMuseumInDatabase,
  listStagesInMuseumInDatabase,
} from "./memory-repository.ts";
import { isPublicImageAccessibleInDatabase } from "./publication-repository.ts";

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

export function listMuseumVisitContentInDatabase(db: DatabaseSync, token: string, query = "") {
  const museum = readMuseumVisitInDatabase(db, token);
  if (!museum) return null;
  const memories = listMemorySummariesInMuseumInDatabase(db, museum.id, false, query, { publicOnly: true }).map(
    withoutMemberIdentity,
  );
  // Shelf counts/previews use all visible memories, not the currently searched subset.
  const shelfMemories = query
    ? listMemorySummariesInMuseumInDatabase(db, museum.id, false, "", { publicOnly: true })
    : memories;
  const stages = listStagesInMuseumInDatabase(db, museum.id, false, undefined, true).map(
    (stage) => {
      const entries = shelfMemories.filter((memory) => memory.stageId === stage.id);
      return {
        ...withoutMemberIdentity(stage),
        memoryCount: entries.length,
        previewImageKeys: entries
          .map((memory) => memory.coverKey)
          .filter((key): key is string => Boolean(key))
          .slice(0, 3),
      };
    },
  );
  return { museum, memories, stages, recallMemoryIds: shelfMemories.map((memory) => memory.id) };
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
