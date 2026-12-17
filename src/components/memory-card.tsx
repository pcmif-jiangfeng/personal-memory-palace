import Link from "next/link";
import type { MemorySummary } from "@/domain/models";
import { copy } from "@/i18n/zh-CN";
import { exhibitionUrl } from "@/domain/gallery-links";
import { imageStorage } from "@/storage/local-image-storage";
import { imageVariantUrl } from "@/components/image-variant-url";
import { museumVisitPath, museumVisitImageUrl } from "@/domain/museum-visit";

export function MemoryCard({
  memory,
  museumId,
  eventDate,
  inCollection,
  museumShareToken,
}: {
  memory: MemorySummary;
  museumId?: string;
  eventDate?: string;
  inCollection?: boolean;
  museumShareToken?: string;
}) {
  const imagePath = memory.coverKey ? imageStorage.resolve(memory.coverKey).publicPath : null;

  return (
    <Link
      className="memory-card"
      id={inCollection ? `memory-${memory.id}` : undefined}
      href={
        museumShareToken
          ? museumVisitPath(museumShareToken, "memories", memory.id)
          : museumId
            ? exhibitionUrl(museumId, memory.id, eventDate?.slice(0, 4))
            : `/memories/${encodeURIComponent(memory.id)}`
      }
    >
      <div className="memory-card-image">
        {imagePath ? (
          <img
            src={imageVariantUrl(museumVisitImageUrl(imagePath, museumShareToken))}
            alt=""
            loading="lazy"
          />
        ) : (
          <span>Memory</span>
        )}
      </div>
      <div className="memory-card-copy">
        <p className="memory-card-stage">
          {eventDate && (
            <time dateTime={eventDate}>
              {Number(eventDate.slice(5, 7))} 月 {Number(eventDate.slice(8))} 日
            </time>
          )}
          {memory.stageTitle ?? copy.common.uncategorized}
        </p>
        <h3>{memory.title}</h3>
        <p className="memory-card-story">{memory.story}</p>
        <div className="memory-card-footer">
          <span>{copy.common.imageCount(memory.imageCount)}</span>
          <span>{copy.gallery.enterMemory} →</span>
        </div>
      </div>
    </Link>
  );
}
