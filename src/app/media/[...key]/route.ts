import { readFile, stat } from "node:fs/promises";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { currentUser } from "@/user-auth";
import { getDatabase } from "@/data/database";
import {
  canReadMuseumPhoto,
  optimizedPhotoKeyPattern,
  isPhotoMediaAvailable,
} from "@/data/photo-access";
import { isSharedImageAccessible, shareAccessCookieName } from "@/data/share-repository";
import { canReadMuseumVisitImageInDatabase } from "@/data/museum-visit";
import {
  readOrCreateImagePreview,
  resolveImagePreviewPath,
  resolveStoredImagePath,
} from "@/storage/local-image-storage";

export const runtime = "nodejs";

export async function GET(request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const { key: segments } = await params;
  const key = segments.join("/");
  if (!optimizedPhotoKeyPattern.test(key) || !isPhotoMediaAvailable(getDatabase(), key)) {
    return new NextResponse(null, { status: 404 });
  }
  const variant = new URL(request.url).searchParams.get("variant");
  if (variant !== null && variant !== "thumbnail" && variant !== "preview") {
    return new NextResponse(null, { status: 404 });
  }

  const museumToken = new URL(request.url).searchParams.get("museumShare");
  if (museumToken !== null) {
    if (!canReadMuseumVisitImageInDatabase(getDatabase(), museumToken, key)) {
      return new NextResponse(null, { status: 404 });
    }
  } else if (!canReadMuseumPhoto(getDatabase(), (await currentUser())?.id ?? null, key)) {
    const token = new URL(request.url).searchParams.get("share");
    const sharedImage =
      token && /^[A-Za-z0-9_-]{10,200}$/.test(token)
        ? isSharedImageAccessible(
            token,
            key,
            (await cookies()).get(shareAccessCookieName(token))?.value,
          )
        : false;
    if (!sharedImage) {
      return new NextResponse(null, { status: 404 });
    }
  }

  try {
    const imagePath = resolveStoredImagePath(key);
    const source = await stat(imagePath);
    const etag = `W/"${source.mtimeMs}-${source.size}-${variant ?? "full"}"`;
    const headers = {
      "Cache-Control": "private, no-store",
      "Content-Type": "image/webp",
      ETag: etag,
      "X-Content-Type-Options": "nosniff",
    };
    if (request.headers.get("if-none-match") === etag) {
      return new NextResponse(null, { status: 304, headers });
    }
    const image = variant
      ? await readOrCreateImagePreview(
          imagePath,
          resolveImagePreviewPath(key, variant),
          source.mtimeMs,
          variant,
        )
      : await readFile(imagePath);
    return new NextResponse(new Uint8Array(image), {
      headers,
    });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}
