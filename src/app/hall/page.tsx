import { notFound, unstable_rethrow } from "next/navigation";
import { getDatabase } from "@/data/database";
import { memberGalleryProfile } from "@/data/museum-profile";
import {
  hasUnfiledMemories,
  listMemorySummariesInMuseumInDatabase,
  listStagesInMuseumInDatabase,
  readChapterRoom,
} from "@/data/memory-repository";
import { memoryPageScope } from "@/memory-page-scope";
import { imageStorage } from "@/storage/local-image-storage";
import { imageVariantUrl } from "@/components/image-variant-url";
import { atrium, gallery, unfiledId } from "./floor";
import { Hall } from "./hall";
import "./hall.css";

export const dynamic = "force-dynamic";

export default async function HallPage({
  searchParams,
}: {
  searchParams: Promise<{
    museumId?: string;
    chapter?: string | string[];
    room?: string | string[];
  }>;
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
  const stages = listStagesInMuseumInDatabase(db, museumId).map(({ id, title, description }) => ({
    id,
    title,
    description,
  }));
  if (hasUnfiledMemories(db, museumId)) {
    stages.push({
      id: unfiledId,
      title: "未归类",
      description: "这里收着还没有放进人生章节的记忆。",
    });
  }
  const chapter = stages.find((stage) => stage.id === params.chapter);
  if (params.chapter !== undefined && !chapter?.id) notFound();
  const requested = params.room ?? "1";
  if (
    typeof requested !== "string" ||
    !/^[1-9]\d*$/.test(requested) ||
    !Number.isSafeInteger(Number(requested)) ||
    (!chapter && params.room !== undefined)
  )
    notFound();
  const exhibit = chapter
    ? readChapterRoom(
        db,
        museumId,
        chapter.id === unfiledId ? null : chapter.id,
        Number(requested),
        gallery.prints.length,
      )
    : undefined;
  const memories = (
    exhibit?.memories ??
    listMemorySummariesInMuseumInDatabase(db, museumId, false, "", { offset: 0 }).slice(
      0,
      atrium.prints.length,
    )
  ).map(({ id, title, coverKey, story }) => ({
    id,
    title,
    story: story.slice(0, 240),
    photo: coverKey ? imageVariantUrl(imageStorage.resolve(coverKey).publicPath, "preview") : null,
  }));
  return (
    <Hall
      key={JSON.stringify([scope.userId, museumId, chapter?.id, exhibit?.room])}
      userId={scope.userId}
      chapter={
        chapter &&
        exhibit && {
          id: chapter.id,
          title: chapter.title,
          description: chapter.description,
          room: exhibit.room,
          rooms: exhibit.rooms,
          entries: exhibit.entries,
        }
      }
      museumId={museumId}
      name={profile.name}
      memories={memories}
      stages={stages.map(({ id, title }) => ({ id, title }))}
    />
  );
}
