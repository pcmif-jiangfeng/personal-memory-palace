import { ApiError } from "./errors.ts";
import { isMemoryDate, museumToday } from "../domain/memory-date.ts";
import {
  EXHIBIT_DESCRIPTION_MAX_LENGTH,
  EXHIBIT_TITLE_MAX_LENGTH,
  LATER_NOTE_MAX_LENGTH,
  MAX_BATCH_ITEMS,
  MAX_IDENTIFIER_LENGTH,
  MAX_MEMORY_PHOTOS,
  MAX_PASSWORD_LENGTH,
  MIN_USER_PASSWORD_LENGTH,
  MAX_RELATED_MEMORIES,
  MEMORY_STORY_MAX_LENGTH,
  MEMORY_TITLE_MAX_LENGTH,
  STAGE_DESCRIPTION_MAX_LENGTH,
  STAGE_TITLE_MAX_LENGTH,
} from "../domain/rules.ts";

type JsonObject = Record<string, unknown>;

function objectValue(value: unknown): JsonObject {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ApiError("INVALID_JSON_BODY", 400);
  }
  return value as JsonObject;
}

function stringValue(
  object: JsonObject,
  key: string,
  options: { required?: boolean; maxLength?: number; trim?: boolean } = {},
): string | undefined {
  const value = object[key];
  if (value === undefined || value === null) {
    if (options.required) throw new ApiError(`INVALID_${key.toUpperCase()}`, 400);
    return undefined;
  }
  if (typeof value !== "string") throw new ApiError(`INVALID_${key.toUpperCase()}`, 400);
  const normalized = options.trim === false ? value : value.trim();
  if (options.required && !normalized) throw new ApiError(`INVALID_${key.toUpperCase()}`, 400);
  if (options.maxLength && normalized.length > options.maxLength) {
    throw new ApiError(`${key.toUpperCase()}_TOO_LONG`, 400);
  }
  return normalized;
}

function optionalIdentifier(object: JsonObject, key: string): string | null | undefined {
  if (object[key] === null) return null;
  return stringValue(object, key, { maxLength: MAX_IDENTIFIER_LENGTH });
}

function stringArray(
  object: JsonObject,
  key: string,
  options: { required?: boolean; min?: number; max: number },
): string[] {
  const value = object[key];
  if (value === undefined && !options.required) return [];
  if (
    !Array.isArray(value) ||
    value.some(
      (item) => typeof item !== "string" || !item.trim() || item.length > MAX_IDENTIFIER_LENGTH,
    )
  ) {
    throw new ApiError(`INVALID_${key.toUpperCase()}`, 400);
  }
  if ((options.min ?? 0) > value.length || value.length > options.max) {
    throw new ApiError(`INVALID_${key.toUpperCase()}`, 400);
  }
  return [...new Set(value.map((item) => item.trim()))];
}

export async function readJsonObject(request: Request): Promise<JsonObject> {
  try {
    return objectValue(await request.json());
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("INVALID_JSON_BODY", 400);
  }
}

export async function parseOwnerLogin(request: Request) {
  const input = await readJsonObject(request);
  return {
    password: stringValue(input, "password", {
      required: true,
      maxLength: MAX_PASSWORD_LENGTH,
      trim: false,
    })!,
  };
}

export async function parseUserRegistration(request: Request) {
  const input = await readJsonObject(request);
  const email = stringValue(input, "email", { required: true, maxLength: 254 })!.toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ApiError("INVALID_EMAIL", 400);
  }
  const password = stringValue(input, "password", {
    required: true,
    maxLength: MAX_PASSWORD_LENGTH,
    trim: false,
  })!;
  if (password.trim().length < MIN_USER_PASSWORD_LENGTH)
    throw new ApiError("PASSWORD_TOO_SHORT", 400);
  if (input.confirmPassword !== password) throw new ApiError("PASSWORD_CONFIRMATION_MISMATCH", 400);
  return {
    email,
    password,
    displayName: stringValue(input, "displayName", { required: true, maxLength: 50 })!,
  };
}

export async function parseEmailVerification(request: Request) {
  const input = await readJsonObject(request);
  if (typeof input.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(input.token)) {
    throw new ApiError("INVALID_VERIFICATION_TOKEN", 400);
  }
  return { token: input.token };
}

export async function parseResendVerification(request: Request) {
  const input = await readJsonObject(request);
  const email = stringValue(input, "email", { required: true, maxLength: 254 })!.toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ApiError("INVALID_EMAIL", 400);
  }
  return { email };
}

export async function parseUserLogin(request: Request) {
  const input = await readJsonObject(request);
  const email = stringValue(input, "email", { required: true, maxLength: 254 })!.toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ApiError("INVALID_EMAIL", 400);
  }
  return {
    email,
    password: stringValue(input, "password", {
      required: true,
      maxLength: MAX_PASSWORD_LENGTH,
      trim: false,
    })!,
  };
}

export async function parsePasswordResetConfirmation(request: Request) {
  const input = await readJsonObject(request);
  if (typeof input.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(input.token)) {
    throw new ApiError("INVALID_RESET_TOKEN", 400);
  }
  const password = stringValue(input, "newPassword", {
    required: true,
    maxLength: MAX_PASSWORD_LENGTH,
    trim: false,
  })!;
  if (password.trim().length < MIN_USER_PASSWORD_LENGTH)
    throw new ApiError("PASSWORD_TOO_SHORT", 400);
  return { token: input.token, newPassword: password };
}

export async function parseShareAccess(request: Request) {
  const input = await readJsonObject(request);
  return {
    token: stringValue(input, "token", { required: true, maxLength: MAX_IDENTIFIER_LENGTH })!,
    password: stringValue(input, "password", { maxLength: MAX_PASSWORD_LENGTH, trim: false }),
  };
}

export async function parseShareConfiguration(request: Request) {
  const input = await readJsonObject(request);
  const enabled = input.enabled;
  const mode = input.mode ?? "link";
  if (typeof enabled !== "boolean") throw new ApiError("INVALID_ENABLED", 400);
  if (mode !== "link" && mode !== "password") throw new ApiError("INVALID_MODE", 400);
  if (input.rotate !== undefined && typeof input.rotate !== "boolean") {
    throw new ApiError("INVALID_ROTATE", 400);
  }
  return {
    memoryId: stringValue(input, "memoryId", { required: true, maxLength: MAX_IDENTIFIER_LENGTH })!,
    enabled,
    mode: mode as "link" | "password",
    password: stringValue(input, "password", { maxLength: MAX_PASSWORD_LENGTH, trim: false }),
    rotate: input.rotate === true,
  };
}

export async function parseStageInput(request: Request, requireVersion = false) {
  const input = await readJsonObject(request);
  if (requireVersion && (!Number.isSafeInteger(input.version) || (input.version as number) < 1))
    throw new ApiError("INVALID_STAGE_VERSION", 400);
  return {
    version: requireVersion ? (input.version as number) : undefined,
    title: stringValue(input, "title", { required: true, maxLength: STAGE_TITLE_MAX_LENGTH })!,
    description:
      stringValue(input, "description", { maxLength: STAGE_DESCRIPTION_MAX_LENGTH }) ?? "",
    coverPhotoId: optionalIdentifier(input, "coverPhotoId"),
  };
}

function parseEventDate(value: unknown) {
  if (value === undefined || value === null) return value;
  if (!isMemoryDate(value) || value > museumToday()) throw new ApiError("INVALID_EVENT_DATE", 400);
  return value;
}

function draftReference(input: JsonObject) {
  if (input.draftId === undefined && input.draftVersion === undefined) return undefined;
  const id = stringValue(input, "draftId", { required: true, maxLength: MAX_IDENTIFIER_LENGTH })!;
  const version = input.draftVersion;
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 1)
    throw new ApiError("INVALID_DRAFT_VERSION", 400);
  return { id, version };
}

export async function parseDraftDelete(request: Request) {
  const ref = draftReference(await readJsonObject(request));
  if (!ref) throw new ApiError("INVALID_DRAFT", 400);
  return ref;
}

export async function parseCreateMemory(request: Request, draft = false) {
  const input = await readJsonObject(request);
  return {
    draftRef: draftReference(input),
    eventDate: parseEventDate(input.eventDate),
    title:
      stringValue(input, "title", {
        required: !draft,
        trim: !draft,
        maxLength: MEMORY_TITLE_MAX_LENGTH,
      }) ?? "",
    story:
      stringValue(input, "story", {
        required: !draft,
        trim: !draft,
        maxLength: MEMORY_STORY_MAX_LENGTH,
      }) ?? "",
    photoIds: stringArray(input, "photoIds", { required: true, min: 1, max: MAX_MEMORY_PHOTOS }),
    coverPhotoId: stringValue(input, "coverPhotoId", {
      required: true,
      maxLength: MAX_IDENTIFIER_LENGTH,
    })!,
    stageId: optionalIdentifier(input, "stageId"),
    relatedMemoryIds: stringArray(input, "relatedMemoryIds", { max: MAX_RELATED_MEMORIES }),
  };
}

export async function parseMemoryAction(request: Request) {
  const input = await readJsonObject(request);
  const action = stringValue(input, "action", { required: true, maxLength: 30 })!;
  const versionRequired = [
    "details",
    "relations",
    "addPhotos",
    "removePhoto",
    "reorderPhotos",
    "setCover",
    "exhibitMetadata",
  ].includes(action);
  if (versionRequired && (!Number.isSafeInteger(input.version) || (input.version as number) < 1)) {
    throw new ApiError("INVALID_MEMORY_VERSION", 400);
  }
  if (action === "publication") {
    if (typeof input.isPublic !== "boolean") throw new ApiError("INVALID_IS_PUBLIC", 400);
    return { action, isPublic: input.isPublic } as const;
  }
  if (action === "details") {
    return {
      action,
      version: input.version as number,
      title: stringValue(input, "title", { required: true, maxLength: MEMORY_TITLE_MAX_LENGTH })!,
      story: stringValue(input, "story", { required: true, maxLength: MEMORY_STORY_MAX_LENGTH })!,
      ...(input.eventDate === undefined ? {} : { eventDate: parseEventDate(input.eventDate) }),
      stageId: optionalIdentifier(input, "stageId"),
    } as const;
  }
  if (action === "note") {
    return {
      action,
      content: stringValue(input, "content", { required: true, maxLength: LATER_NOTE_MAX_LENGTH })!,
    } as const;
  }
  if (action === "relations") {
    return {
      action,
      version: input.version as number,
      relatedMemoryIds: stringArray(input, "relatedMemoryIds", { max: MAX_RELATED_MEMORIES }),
    } as const;
  }
  if (action === "addPhotos") {
    return {
      action,
      version: input.version as number,
      photoIds: stringArray(input, "photoIds", {
        required: true,
        min: 1,
        max: MAX_MEMORY_PHOTOS,
      }),
    } as const;
  }
  if (action === "removePhoto" || action === "setCover") {
    return {
      action,
      version: input.version as number,
      photoId: stringValue(input, "photoId", {
        required: true,
        maxLength: MAX_IDENTIFIER_LENGTH,
      })!,
    } as const;
  }
  if (action === "reorderPhotos") {
    return {
      action,
      version: input.version as number,
      photoIds: stringArray(input, "photoIds", { max: MAX_MEMORY_PHOTOS }),
    } as const;
  }
  if (action === "exhibitMetadata") {
    return {
      action,
      version: input.version as number,
      photoId: stringValue(input, "photoId", {
        required: true,
        maxLength: MAX_IDENTIFIER_LENGTH,
      })!,
      title: stringValue(input, "title", { maxLength: EXHIBIT_TITLE_MAX_LENGTH }) ?? "",
      description:
        stringValue(input, "description", { maxLength: EXHIBIT_DESCRIPTION_MAX_LENGTH }) ?? "",
    } as const;
  }
  if (action === "trash" || action === "restore") return { action } as const;
  if (action === "permanent" && input.confirm === true) return { action, confirm: true } as const;
  throw new ApiError("INVALID_ACTION", 400);
}

export async function parseTrashAction(request: Request) {
  const input = await readJsonObject(request);
  const type = input.type;
  const action = input.action;
  if (type !== "memory" && type !== "stage" && type !== "photo")
    throw new ApiError("INVALID_TYPE", 400);
  if (action !== "trash" && action !== "restore" && action !== "permanent")
    throw new ApiError("INVALID_ACTION", 400);
  if (action === "permanent" && input.confirm !== true) throw new ApiError("CONFIRM_REQUIRED", 400);
  return {
    type: type as "memory" | "stage" | "photo",
    action: action as "trash" | "restore" | "permanent",
    ids:
      input.ids === undefined
        ? [stringValue(input, "id", { required: true, maxLength: MAX_IDENTIFIER_LENGTH })!]
        : stringArray(input, "ids", { required: true, min: 1, max: MAX_BATCH_ITEMS }),
  };
}

export async function parsePhotoBatchDelete(request: Request) {
  const input = await readJsonObject(request);
  return {
    ids: stringArray(input, "ids", {
      required: true,
      min: 1,
      max: MAX_BATCH_ITEMS,
    }),
  };
}
