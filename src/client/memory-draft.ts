import type { CreateMemoryInput } from "./memory-api";
import { isMemoryDate } from "../domain/memory-date.ts";

const prefix = "palace:new-memory:";
const notePrefix = "palace:new-note:";

export function noteDraftKey(userId: string, museumId: string, memoryId: string) {
  return notePrefix + JSON.stringify([userId, museumId, memoryId]);
}

export function memoryDraftKey(userId: string, museumId: string, photoIds: string[]) {
  return prefix + JSON.stringify([userId, museumId, photoIds]);
}

export type MemoryDraft = Omit<CreateMemoryInput, "photoIds">;

export function parseDraft(raw: string): MemoryDraft | null {
  const value = JSON.parse(raw);
  if (
    typeof value?.title !== "string" ||
    typeof value.story !== "string" ||
    (value.eventDate != null && !isMemoryDate(value.eventDate)) ||
    typeof value.coverPhotoId !== "string" ||
    !(value.stageId === null || typeof value.stageId === "string") ||
    !Array.isArray(value.relatedMemoryIds) ||
    !value.relatedMemoryIds.every((id: unknown) => typeof id === "string")
  )
    return null;
  return value;
}

export function clearMemoryDrafts() {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(prefix) || key.startsWith(notePrefix)) sessionStorage.removeItem(key);
    }
  } catch {
    // Storage can be disabled independently of the login cookie.
  }
}
