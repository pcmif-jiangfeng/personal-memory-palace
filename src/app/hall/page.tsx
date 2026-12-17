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
import { atrium, gallery } from "./floor";
import { Hall } from "./hall";
import "./hall.css";

export const dynamic = "force-dynamic";

export default async function HallPage({
  searchParams,
}: {
  searchParams: Promise<{ museumId?: string; chapter?: string | string[] }>;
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
  const stages = listStagesInMuseumInDatabase(db, museumId);
  const chapter = stages.find((stage) => stage.id === params.chapter);
  if (params.chapter !== undefined && !chapter?.id) notFound();
  const memories = listMemorySummariesInMuseumInDatabase(db, museumId, false, "", {
    offset: 0,
    stageId: chapter?.id,
  })
    .slice(0, (chapter ? gallery : atrium).prints.length)
    .map(({ id, title, coverKey, story }) => ({
      id,
      title,
      story: story.slice(0, 240),
      photo: coverKey
        ? imageVariantUrl(imageStorage.resolve(coverKey).publicPath, "preview")
        : null,
    }));
  const positionKey = "hall:" + JSON.stringify([scope.userId, museumId, chapter?.id]);
  return (
    <Hall
      key={positionKey}
      positionKey={positionKey}
      chapter={
        chapter && { id: chapter.id, title: chapter.title, description: chapter.description }
      }
      museumId={museumId}
      name={profile.name}
      memories={memories}
      stages={stages.map(({ id, title }) => ({ id, title }))}
    />
  );
}
