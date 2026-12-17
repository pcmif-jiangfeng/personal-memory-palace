import { notFound } from "next/navigation";
import { getDatabase } from "@/data/database";
import { createHash } from "node:crypto";
import {
  hasUnfiledMemories,
  listMemorySummariesInMuseumInDatabase,
  listStagesInMuseumInDatabase,
  readChapterRoom,
} from "@/data/memory-repository";
import { museumVisitImageUrl } from "@/domain/museum-visit";
import { imageStorage } from "@/storage/local-image-storage";
import { atrium, gallery, unfiledId } from "./floor";
import { Hall } from "./hall";
import "./hall.css";

export type HallQuery = { chapter?: string | string[]; room?: string | string[] };

export function MuseumHall({
  museumId,
  name,
  audience,
  params,
}: {
  museumId: string;
  name: string;
  params: HallQuery;
  audience: { userId: string } | { token: string };
}) {
  const db = getDatabase();
  const publicOnly = "token" in audience;
  const scope = publicOnly ? { token: audience.token } : { museumId };
  // Scope position storage to the sharing link without persisting its credential.
  const visitorKey = publicOnly
    ? createHash("sha256").update(audience.token).digest("hex")
    : audience.userId;
  const stages = listStagesInMuseumInDatabase(db, museumId, false, undefined, publicOnly).map(
    ({ id, title, description }) => ({
      id,
      title,
      description,
    }),
  );
  if (hasUnfiledMemories(db, museumId, publicOnly)) {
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
        publicOnly,
      )
    : undefined;
  const memories = (
    exhibit?.memories ??
    listMemorySummariesInMuseumInDatabase(db, museumId, false, "", { offset: 0, publicOnly }).slice(
      0,
      atrium.prints.length,
    )
  ).map(({ id, title, coverKey, story }) => ({
    id,
    title,
    story: story.slice(0, 240),
    photo: coverKey
      ? museumVisitImageUrl(imageStorage.resolve(coverKey).publicPath, scope.token)
      : null,
  }));
  return (
    <Hall
      key={JSON.stringify([visitorKey, museumId, chapter?.id, exhibit?.room])}
      visitorKey={visitorKey}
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
      scope={scope}
      name={name}
      memories={memories}
      stages={stages.map(({ id, title }) => ({ id, title }))}
    />
  );
}
