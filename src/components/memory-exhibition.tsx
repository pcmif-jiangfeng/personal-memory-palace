import Link from "next/link";
import type { MemoryDetails } from "@/domain/models";
import { MemoryCard } from "@/components/memory-card";
import { copy } from "@/i18n/zh-CN";
import { imageStorage } from "@/storage/local-image-storage";
import { imageVariantUrl } from "@/components/image-variant-url";
import { PhotoViewer } from "@/components/photo-viewer";
import { MemoryAttribution } from "@/components/memory-attribution";
import { museumVisitPath, museumVisitImageUrl } from "@/domain/museum-visit";

export function MemoryExhibition({
  memory,
  visitor = false,
  shareToken,
  museumShareToken,
}: {
  memory: MemoryDetails;
  visitor?: boolean;
  shareToken?: string;
  museumShareToken?: string;
}) {
  const imagePath = memory.coverKey ? imageStorage.resolve(memory.coverKey).publicPath : null;
  const accessibleImagePath = (path: string) =>
    shareToken
      ? `${path}?share=${encodeURIComponent(shareToken)}`
      : museumVisitImageUrl(path, museumShareToken);
  const viewerImages = memory.images.map((image) => ({
    id: image.id,
    src: accessibleImagePath(imageStorage.resolve(image.storageKey).publicPath),
    alt: image.altText,
    exhibitTitle: image.exhibitTitle,
    exhibitDescription: image.exhibitDescription,
  }));
  return (
    <article className="exhibition">
      <header className="exhibition-opening section-shell">
        <div className="exhibition-title-block">
          <p className="eyebrow">{visitor ? "VISITOR EXHIBITION" : copy.exhibition.label}</p>
          <p className="exhibition-stage">{memory.stageTitle ?? copy.common.uncategorized}</p>
          <h1>{memory.title}</h1>
          {!visitor ? <MemoryAttribution memory={memory} /> : null}
        </div>
        {imagePath ? (
          <figure className="exhibition-hero">
            <img
              className="exhibition-image"
              src={imageVariantUrl(accessibleImagePath(imagePath), "preview")}
              alt={memory.title}
            />
          </figure>
        ) : null}
      </header>
      <section className="story-hall section-shell">
        <div className="story-label">
          <span>01</span>
          <h2>{copy.exhibition.story}</h2>
        </div>
        <p>{memory.story}</p>
      </section>
      {memory.images.length ? (
        <section className="exhibition-section exhibition-gallery-section section-shell">
          <div className="exhibition-section-heading">
            <span>02</span>
            <h2>{copy.exhibition.gallery}</h2>
          </div>
          <div className="exhibition-gallery">
            {memory.images.map((image) => (
              <figure key={image.id}>
                <PhotoViewer
                  images={viewerImages}
                  initialImageId={image.id}
                  imageClassName="exhibition-gallery-image"
                  loading="lazy"
                />
                {image.exhibitTitle || image.exhibitDescription ? (
                  <figcaption>
                    {image.exhibitTitle ? <strong>{image.exhibitTitle}</strong> : null}
                    {image.exhibitDescription ? <p>{image.exhibitDescription}</p> : null}
                  </figcaption>
                ) : null}
              </figure>
            ))}
          </div>
        </section>
      ) : null}
      <section className="exhibition-section later-notes-hall section-shell">
        <div className="exhibition-section-heading">
          <span>03</span>
          <h2>{copy.exhibition.laterNotes}</h2>
        </div>
        <div className="later-notes-list">
          {memory.laterNotes.length ? (
            memory.laterNotes.map((note) => (
              <article className="later-note" key={note.id}>
                <time>
                  {new Intl.DateTimeFormat("zh-CN", { dateStyle: "long" }).format(
                    new Date(note.createdAt),
                  )}
                </time>
                <p>{note.content}</p>
                <p className="field-help">作者：{note.authorDisplayName || "历史作者未知"}</p>
              </article>
            ))
          ) : (
            <p className="quiet-empty">{copy.exhibition.noLaterNotes}</p>
          )}
        </div>
      </section>
      {(!visitor || museumShareToken) && memory.relatedMemories.length ? (
        <section className="exhibition-section">
          <div className="section-shell">
            <div className="exhibition-section-heading">
              <span>04</span>
              <h2>{copy.exhibition.related}</h2>
            </div>
            <div className="memory-grid related-memory-grid">
              {memory.relatedMemories.map((related) => (
                <MemoryCard key={related.id} memory={related} museumShareToken={museumShareToken} />
              ))}
            </div>
          </div>
        </section>
      ) : null}
      <footer className="exhibition-stage-hall">
        <div className="section-shell">
          <p>{copy.exhibition.stage}</p>
          {(!visitor || museumShareToken) && memory.stageId ? (
            <Link
              href={
                museumShareToken
                  ? museumVisitPath(museumShareToken, "stages", memory.stageId)
                  : `/stages/${memory.stageId}`
              }
            >
              {memory.stageTitle} <span>→</span>
            </Link>
          ) : (
            <strong>{memory.stageTitle ?? copy.common.uncategorized}</strong>
          )}
        </div>
      </footer>
    </article>
  );
}
