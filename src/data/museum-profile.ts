import type { DatabaseSync } from "node:sqlite";
import { ApiError } from "../http/errors.ts";
import { findMuseumByIdInDatabase } from "./museum-repository.ts";
import { selectOwnedMuseumInDatabase } from "./museum-owner-selection.ts";
import { withTransaction } from "./transaction.ts";

interface MuseumProfileInput {
  name: string;
  description: string;
  coverPhotoId: string | null;
  version: number;
}

export function memberGalleryProfile(database: DatabaseSync, museumId: string) {
  return database
    .prepare(
      `SELECT m.name, m.description, p.optimized_storage_key AS coverKey
       FROM museums m
       LEFT JOIN uploaded_photos p ON p.id = m.cover_photo_id AND p.museum_id = m.id
         AND p.trashed_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM photo_deletion_jobs WHERE photo_id = p.id)
       WHERE m.id = ? AND m.status = 'active'`,
    )
    .get(museumId) as { name: string; description: string; coverKey: string | null } | undefined;
}

export function museumCoverChoicesInDatabase(
  database: DatabaseSync,
  museumId: string,
  currentCoverId: string | null,
) {
  const rows = database
    .prepare(
      `SELECT id, original_name AS name FROM uploaded_photos
    WHERE museum_id = ? AND trashed_at IS NULL AND NOT EXISTS (SELECT 1 FROM photo_deletion_jobs WHERE photo_id = uploaded_photos.id)
    ORDER BY (id = ?) DESC, created_at DESC, id LIMIT 60`,
    )
    .all(museumId, currentCoverId) as { id: string; name: string }[];
  return rows.map(({ id, name }) => ({ id, name }));
}

export function updateOwnMuseumProfileInDatabase(
  database: DatabaseSync,
  ownerId: string,
  input: MuseumProfileInput,
  museumId?: string | null,
) {
  return withTransaction(database, () => {
    const museum = selectOwnedMuseumInDatabase(database, ownerId, museumId);
    if (!Number.isSafeInteger(input.version) || input.version < 1)
      throw new ApiError("INVALID_MUSEUM_VERSION", 400);
    if (input.version !== museum.version) throw new ApiError("MUSEUM_VERSION_CONFLICT", 409);
    if (
      input.coverPhotoId !== null &&
      !database
        .prepare(
          `SELECT id FROM uploaded_photos
      WHERE id = ? AND museum_id = ? AND trashed_at IS NULL AND NOT EXISTS (SELECT 1 FROM photo_deletion_jobs WHERE photo_id = uploaded_photos.id)`,
        )
        .get(input.coverPhotoId, museum.id)
    ) {
      throw new ApiError("INVALID_COVER_PHOTO", 400);
    }
    if (
      museum.name === input.name &&
      museum.description === input.description &&
      museum.coverPhotoId === input.coverPhotoId
    )
      return museum;
    const result = database
      .prepare(
        "UPDATE museums SET name = ?, description = ?, cover_photo_id = ?, version = version + 1, updated_at = ?, last_edited_by_user_id = ? WHERE id = ? AND owner_id = ? AND version = ?",
      )
      .run(
        input.name,
        input.description,
        input.coverPhotoId,
        new Date().toISOString(),
        ownerId,
        museum.id,
        ownerId,
        input.version,
      );
    if (!result.changes) throw new ApiError("MUSEUM_VERSION_CONFLICT", 409);
    return findMuseumByIdInDatabase(database, museum.id)!;
  });
}
