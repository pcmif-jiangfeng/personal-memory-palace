import { randomUUID } from "node:crypto";
import { getDatabase } from "./database.ts";
import type { UploadedPhoto } from "../domain/models.ts";
import type { SavedImage } from "../storage/image-storage.ts";
import { withTransaction } from "./transaction.ts";
import { DomainError } from "../domain/errors.ts";
import { readNullableString, readNumber, readString } from "./row-readers.ts";

interface PhotoRow {
  id: string;
  original_name: string;
  mime_type: string;
  optimized_storage_key: string;
  original_storage_key: string | null;
  width: number;
  height: number;
  created_at: string;
  used_at: string | null;
  library_archived_at: string | null;
}

interface PhotoReferenceRow {
  photo_id: string;
  memory_id: string;
  memory_title: string;
  stage_id: string | null;
}

function readPhotoRow(row: Record<string, unknown>): PhotoRow {
  return {
    id: readString(row, "id"),
    original_name: readString(row, "original_name"),
    mime_type: readString(row, "mime_type"),
    optimized_storage_key: readString(row, "optimized_storage_key"),
    original_storage_key: readNullableString(row, "original_storage_key"),
    width: readNumber(row, "width"),
    height: readNumber(row, "height"),
    created_at: readString(row, "created_at"),
    used_at: readNullableString(row, "used_at"),
    library_archived_at: readNullableString(row, "library_archived_at"),
  };
}

function readPhotoReferenceRow(row: Record<string, unknown>): PhotoReferenceRow {
  return {
    photo_id: readString(row, "photo_id"),
    memory_id: readString(row, "memory_id"),
    memory_title: readString(row, "memory_title"),
    stage_id: readNullableString(row, "stage_id"),
  };
}

export interface WorkspacePhoto extends UploadedPhoto {
  libraryMember: boolean;
  activeMemoryCount: number;
  memoryTitles: string[];
  stageIds: string[];
}

export interface PhotoCatalogQuery {
  source: "recent" | "library";
  usage?: "all" | "used" | "unused";
  stageId?: string;
  query?: string;
  cursor?: string;
  limit?: number;
}

export interface PhotoCatalogPage {
  items: WorkspacePhoto[];
  nextCursor: string | null;
}

export function prepareOptimizedUploadInDatabase(
  database: ReturnType<typeof getDatabase>,
  storageKey: string,
  museumId?: string,
): string {
  const id = randomUUID();
  database
    .prepare("INSERT INTO pending_uploads (id, storage_key, created_at, museum_id) VALUES (?, ?, ?, ?)")
    .run(id, storageKey, new Date().toISOString(), museumId ?? null);
  return id;
}

export function prepareOptimizedUpload(storageKey: string): string {
  return prepareOptimizedUploadInDatabase(getDatabase(), storageKey);
}

export function commitOptimizedUploadInDatabase(
  database: ReturnType<typeof getDatabase>,
  operationId: string,
  item: { originalName: string; mimeType: string; saved: SavedImage },
  museumId?: string,
): UploadedPhoto {
  return withTransaction(database, () => {
    const pendingRow = database
      .prepare("SELECT storage_key AS storageKey, museum_id AS museumId FROM pending_uploads WHERE id = ?")
      .get(operationId);
    const pending = pendingRow
      ? { storageKey: readString(pendingRow, "storageKey") }
      : undefined;
    if (!pending || pending.storageKey !== item.saved.optimizedStorageKey || (museumId && pendingRow?.museumId !== museumId)) {
      throw new Error("UPLOAD_OPERATION_NOT_FOUND");
    }
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    database.prepare(`INSERT INTO uploaded_photos
      (id, original_name, mime_type, optimized_storage_key, original_storage_key, width, height, created_at, museum_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
        id, item.originalName, item.mimeType, item.saved.optimizedStorageKey,
        item.saved.originalStorageKey, item.saved.width, item.saved.height, createdAt, museumId ?? null,
      );
    database.prepare("DELETE FROM pending_uploads WHERE id = ?").run(operationId);
    return {
      id,
      originalName: item.originalName,
      mimeType: item.mimeType,
      optimizedStorageKey: item.saved.optimizedStorageKey,
      originalStorageKey: item.saved.originalStorageKey,
      width: item.saved.width,
      height: item.saved.height,
      createdAt,
      usedAt: null,
      libraryArchivedAt: null,
    };
  });
}

export function commitOptimizedUpload(
  operationId: string,
  item: { originalName: string; mimeType: string; saved: SavedImage },
): UploadedPhoto {
  return commitOptimizedUploadInDatabase(getDatabase(), operationId, item);
}

function mapPhoto(row: PhotoRow): UploadedPhoto {
  return {
    id: row.id,
    originalName: row.original_name,
    mimeType: row.mime_type,
    optimizedStorageKey: row.optimized_storage_key,
    originalStorageKey: row.original_storage_key,
    width: row.width,
    height: row.height,
    createdAt: row.created_at,
    usedAt: row.used_at,
    libraryArchivedAt: row.library_archived_at,
  };
}

export function addUploadedPhotos(
  items: Array<{ originalName: string; mimeType: string; saved: SavedImage }>
): UploadedPhoto[] {
  const database = getDatabase();
  const insert = database.prepare(`INSERT INTO uploaded_photos
    (id, original_name, mime_type, optimized_storage_key, original_storage_key, width, height, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const photos: UploadedPhoto[] = [];
  withTransaction(database, () => {
    for (const item of items) {
      const id = randomUUID();
      const createdAt = new Date().toISOString();
      insert.run(id, item.originalName, item.mimeType, item.saved.optimizedStorageKey,
        item.saved.originalStorageKey, item.saved.width, item.saved.height, createdAt);
      photos.push({ id, originalName: item.originalName, mimeType: item.mimeType,
        optimizedStorageKey: item.saved.optimizedStorageKey, originalStorageKey: item.saved.originalStorageKey,
        width: item.saved.width, height: item.saved.height, createdAt, usedAt: null,
        libraryArchivedAt: null });
    }
  });
  return photos;
}

export function listAllUploadedPhotos(museumId?: string): UploadedPhoto[] {
  const rows = getDatabase().prepare(
    "SELECT * FROM uploaded_photos WHERE trashed_at IS NULL AND (? IS NULL OR museum_id=?) ORDER BY created_at DESC"
  ).all(museumId ?? null, museumId ?? null).map(readPhotoRow);
  return rows.map(mapPhoto);
}

export function listUploadedPhotosByIds(ids: string[], museumId?: string): UploadedPhoto[] {
  const uniqueIds = [...new Set(ids)];
  if (uniqueIds.length === 0) return [];
  const placeholders = uniqueIds.map(() => "?").join(",");
  const rows = getDatabase()
    .prepare(`SELECT * FROM uploaded_photos WHERE trashed_at IS NULL AND id IN (${placeholders}) AND (? IS NULL OR museum_id=?)`)
    .all(...uniqueIds, museumId ?? null, museumId ?? null).map(readPhotoRow);
  const photosById = new Map(rows.map((row) => [row.id, mapPhoto(row)]));
  return uniqueIds.flatMap((id) => {
    const photo = photosById.get(id);
    return photo ? [photo] : [];
  });
}

function encodePhotoCursor(row: PhotoRow): string {
  return Buffer.from(`${row.created_at}\n${row.id}`).toString("base64url");
}

function decodePhotoCursor(cursor?: string): { createdAt: string; id: string } | null {
  if (!cursor) return null;
  try {
    const [createdAt, id, ...extra] = Buffer.from(cursor, "base64url").toString().split("\n");
    return createdAt && id && extra.length === 0 ? { createdAt, id } : null;
  } catch {
    return null;
  }
}

const activeReference = `EXISTS (
    SELECT 1 FROM memory_images
    JOIN memories ON memories.id = memory_images.memory_id AND memories.trashed_at IS NULL
    WHERE memory_images.storage_key = uploaded_photos.optimized_storage_key
      AND memories.museum_id IS uploaded_photos.museum_id AND memory_images.museum_id IS uploaded_photos.museum_id
  )`;

// A private draft only affects its author's prompts, never the shared workspace's usage filter.
export function listStoryPhotosInDatabase(
  database: ReturnType<typeof getDatabase>,
  { museumId, userId }: { museumId: string; userId: string },
) {
  return database
    .prepare(
      `SELECT id, optimized_storage_key FROM uploaded_photos
       WHERE museum_id = ? AND trashed_at IS NULL AND NOT ${activeReference}
         AND NOT EXISTS (SELECT 1 FROM photo_deletion_jobs WHERE photo_id = uploaded_photos.id)
         AND id NOT IN (
           SELECT photo.value
           FROM memory_drafts AS draft, json_each(draft.content, '$.photoIds') AS photo
           WHERE draft.museum_id = ? AND draft.user_id = ? AND photo.type = 'text'
         )
       ORDER BY random() LIMIT 8`,
    )
    .all(museumId, museumId, userId)
    .map((row) => ({ id: readString(row, "id"), key: readString(row, "optimized_storage_key") }));
}

function photoCatalogFilter(query: PhotoCatalogQuery, museumId?: string) {
  const libraryMember = `(used_at IS NOT NULL OR library_archived_at IS NOT NULL OR ${activeReference})`;
  const where = ["uploaded_photos.trashed_at IS NULL", query.source === "library" ? libraryMember : `NOT ${libraryMember}`];
  const parameters: Array<string | number> = [];
  if (museumId) { where.push("uploaded_photos.museum_id=?"); parameters.push(museumId); }
  if (query.source === "library" && query.usage === "used") where.push(activeReference);
  if (query.source === "library" && query.usage === "unused") where.push(`NOT ${activeReference}`);
  if (query.stageId) {
    where.push(`EXISTS (
      SELECT 1 FROM memory_images
      JOIN memories ON memories.id = memory_images.memory_id AND memories.trashed_at IS NULL
      WHERE memory_images.storage_key = uploaded_photos.optimized_storage_key
        AND memories.stage_id = ?
        AND EXISTS (SELECT 1 FROM stages s WHERE s.id=memories.stage_id AND s.museum_id IS uploaded_photos.museum_id)
        AND memories.museum_id IS uploaded_photos.museum_id AND memory_images.museum_id IS uploaded_photos.museum_id
    )`);
    parameters.push(query.stageId);
  }
  const normalizedQuery = query.query?.trim().toLocaleLowerCase();
  if (normalizedQuery) {
    where.push(`EXISTS (
      SELECT 1 FROM memory_images
      JOIN memories ON memories.id = memory_images.memory_id AND memories.trashed_at IS NULL
      WHERE memory_images.storage_key = uploaded_photos.optimized_storage_key
        AND lower(memories.title) LIKE ?
        AND memories.museum_id IS uploaded_photos.museum_id AND memory_images.museum_id IS uploaded_photos.museum_id
    )`);
    parameters.push(`%${normalizedQuery}%`);
  }
  return { where, parameters };
}

// Select all matches across pages, independently of the currently displayed cursor.
export function listMatchingPhotoIdsInDatabase(
  database: ReturnType<typeof getDatabase>,
  query: PhotoCatalogQuery,
  museumId: string,
): string[] {
  const { where, parameters } = photoCatalogFilter(query, museumId);
  const matches = database.prepare(`
    SELECT id FROM uploaded_photos
    WHERE ${where.join(" AND ")}
    ORDER BY created_at DESC, id DESC
  `).iterate(...parameters);
  return Array.from(matches, (row) => readString(row, "id"));
}

export function queryWorkspacePhotoCatalogInDatabase(
  database: ReturnType<typeof getDatabase>,
  query: PhotoCatalogQuery,
  museumId?: string,
): PhotoCatalogPage {
  const limit = Math.min(Math.max(query.limit ?? 40, 1), 60);
  const cursor = decodePhotoCursor(query.cursor);
  if (query.cursor && !cursor) throw new DomainError("INVALID_CURSOR");
  const { where, parameters } = photoCatalogFilter(query, museumId);
  if (cursor) {
    where.push("(created_at, id) < (?, ?)");
    parameters.push(cursor.createdAt, cursor.id);
  }
  const rows = database.prepare(`
    SELECT * FROM uploaded_photos
    WHERE ${where.join(" AND ")}
    ORDER BY created_at DESC, id DESC
    LIMIT ?
  `).all(...parameters, limit + 1).map(readPhotoRow);
  const pageRows = rows.slice(0, limit);
  const ids = pageRows.map((row) => row.id);
  const references = ids.length
    ? database.prepare(`
        SELECT uploaded_photos.id AS photo_id, memories.id AS memory_id,
               memories.title AS memory_title, CASE WHEN EXISTS (SELECT 1 FROM stages s WHERE s.id=memories.stage_id AND s.museum_id IS uploaded_photos.museum_id) THEN memories.stage_id ELSE NULL END AS stage_id
        FROM uploaded_photos
        JOIN memory_images ON memory_images.storage_key = uploaded_photos.optimized_storage_key
        JOIN memories ON memories.id = memory_images.memory_id AND memories.trashed_at IS NULL
        WHERE uploaded_photos.id IN (${ids.map(() => "?").join(",")})
          AND memories.museum_id IS uploaded_photos.museum_id AND memory_images.museum_id IS uploaded_photos.museum_id
      `).all(...ids).map(readPhotoReferenceRow)
    : [];
  const referencesByPhoto = new Map<string, { memoryIds: Set<string>; memoryTitles: Set<string>; stageIds: Set<string> }>();
  for (const reference of references) {
    const current = referencesByPhoto.get(reference.photo_id) ?? {
      memoryIds: new Set<string>(), memoryTitles: new Set<string>(), stageIds: new Set<string>(),
    };
    current.memoryIds.add(reference.memory_id);
    current.memoryTitles.add(reference.memory_title);
    if (reference.stage_id) current.stageIds.add(reference.stage_id);
    referencesByPhoto.set(reference.photo_id, current);
  }
  return {
    items: pageRows.map((row) => {
      const photo = mapPhoto(row);
      const reference = referencesByPhoto.get(row.id);
      return {
        ...photo,
        libraryMember: query.source === "library",
        activeMemoryCount: reference?.memoryIds.size ?? 0,
        memoryTitles: [...(reference?.memoryTitles ?? [])],
        stageIds: [...(reference?.stageIds ?? [])],
      };
    }),
    nextCursor: rows.length > limit && pageRows.length
      ? encodePhotoCursor(pageRows[pageRows.length - 1])
      : null,
  };
}

export function queryWorkspacePhotoCatalog(query: PhotoCatalogQuery, museumId?: string): PhotoCatalogPage {
  return queryWorkspacePhotoCatalogInDatabase(getDatabase(), query, museumId);
}

export function listWorkspacePhotoCatalogInDatabase(
  database: ReturnType<typeof getDatabase>,
): WorkspacePhoto[] {
  const photos = database
    .prepare("SELECT * FROM uploaded_photos WHERE trashed_at IS NULL ORDER BY created_at DESC")
    .all().map(readPhotoRow);
  const references = database
    .prepare(
      `SELECT uploaded_photos.id AS photo_id,
              memories.id AS memory_id,
              memories.title AS memory_title,
              memories.stage_id
       FROM uploaded_photos
       JOIN memory_images
         ON memory_images.storage_key = uploaded_photos.optimized_storage_key
       JOIN memories
         ON memories.id = memory_images.memory_id
        AND memories.trashed_at IS NULL`,
    )
    .all().map(readPhotoReferenceRow);
  const referencesByPhoto = new Map<
    string,
    { memoryIds: Set<string>; memoryTitles: Set<string>; stageIds: Set<string> }
  >();
  for (const reference of references) {
    const current = referencesByPhoto.get(reference.photo_id) ?? {
      memoryIds: new Set<string>(),
      memoryTitles: new Set<string>(),
      stageIds: new Set<string>(),
    };
    current.memoryIds.add(reference.memory_id);
    current.memoryTitles.add(reference.memory_title);
    if (reference.stage_id) current.stageIds.add(reference.stage_id);
    referencesByPhoto.set(reference.photo_id, current);
  }
  return photos.map((row) => {
    const photo = mapPhoto(row);
    const reference = referencesByPhoto.get(photo.id);
    return {
      ...photo,
      libraryMember: Boolean(
        photo.usedAt || photo.libraryArchivedAt || (reference?.memoryIds.size ?? 0) > 0,
      ),
      activeMemoryCount: reference?.memoryIds.size ?? 0,
      memoryTitles: [...(reference?.memoryTitles ?? [])],
      stageIds: [...(reference?.stageIds ?? [])],
    };
  });
}

export function archiveUploadedPhoto(photoId: string): { archived: true } {
  return archiveUploadedPhotoInDatabase(getDatabase(), photoId);
}

export function archiveUploadedPhotoInDatabase(
  database: ReturnType<typeof getDatabase>,
  photoId: string,
): { archived: true } {
  const result = database
    .prepare(
      `UPDATE uploaded_photos
       SET library_archived_at = COALESCE(library_archived_at, ?)
       WHERE id = ?`,
    )
    .run(new Date().toISOString(), photoId);
  if (result.changes === 0) throw new DomainError("PHOTO_NOT_FOUND");
  return { archived: true };
}
