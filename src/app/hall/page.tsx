import { notFound, unstable_rethrow } from "next/navigation";
import { getDatabase } from "@/data/database";
import { memberGalleryProfile } from "@/data/museum-profile";
import {
  listMemorySummariesInMuseumInDatabase,
  listStagesInMuseumInDatabase,
} from "@/data/memory-repository";
import { memoryPageScope } from "@/memory-page-scope";
import { imageStorage } from "@/storage/local-image-storage";
import { imageVariantUrl } from "@/components/image-variant-url";
import { frames } from "./floor";
import { Hall } from "./hall";
import "./hall.css";

export const dynamic = "force-dynamic";

export default async function HallPage({
  searchParams,
}: {
  searchParams: Promise<{ museumId?: string }>;
}) {
  const params = await searchParams;
  let scope;
  try {
    scope = await memoryPageScope(params.museumId);
  } catch (error) {
    unstable_rethrow(error);
    notFound();
  }
  const { museumId } = scope;
  const db = getDatabase();
  const profile = memberGalleryProfile(db, museumId);
  if (!profile) notFound();
  const memories = listMemorySummariesInMuseumInDatabase(db, museumId, false, "", { offset: 0 })
    .slice(0, frames.length)
    .map(({ id, title, coverKey, story }) => ({
      id,
      title,
      story: story.slice(0, 240),
      photo: coverKey
        ? imageVariantUrl(imageStorage.resolve(coverKey).publicPath, "preview")
        : null,
    }));
  const stages = listStagesInMuseumInDatabase(db, museumId).map(({ id, title }) => ({ id, title }));
  return (
    <Hall
      key={museumId}
      museumId={museumId}
      name={profile.name}
      memories={memories}
      stages={stages}
    />
  );
}
