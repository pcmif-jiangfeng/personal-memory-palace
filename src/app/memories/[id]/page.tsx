import { unstable_rethrow, notFound } from "next/navigation";
import Link from "next/link";
import { MemoryCard } from "@/components/memory-card";
import {
  findMemoryDetails,
  galleryPageSize,
  listActiveStages,
  listMemoryChoices,
} from "@/data/memory-repository";
import { listUploadedPhotosByIds, queryWorkspacePhotoCatalog } from "@/data/photo-repository";
import { copy } from "@/i18n/zh-CN";
import { imageStorage } from "@/storage/local-image-storage";
import { imageVariantUrl } from "@/components/image-variant-url";
import { MemoryManagement } from "@/components/memory-management";
import { MemoryVersionProvider } from "@/components/memory-version";
import { LaterNoteComposer } from "@/components/later-note-composer";
import { listScopedTrashedLaterNotes } from "@/data/scoped-later-note";
import { memoryPageScope } from "@/memory-page-scope";
import { requireMemoryAccessInDatabase } from "@/data/memory-access";
import { getDatabase } from "@/data/database";
import { collectionUrl, exhibitionUrl } from "@/domain/gallery-links";
import { memoryMuseumUrl } from "@/client/memory-museum-url";
import { PhotoViewer } from "@/components/photo-viewer";
import { MemoryExhibition } from "@/components/memory-exhibition";
import { MemoryAttribution } from "@/components/memory-attribution";
import { MemorySavedNotice } from "@/components/memory-saved-notice";

export const dynamic = "force-dynamic";

export default async function MemoryExhibitionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ museumId?: string; year?: string }>;
}) {
  const { id } = await params;
  const query = await searchParams;
  let scope;
  try {
    scope = await memoryPageScope(query.museumId);
    if (scope)
      requireMemoryAccessInDatabase(getDatabase(), scope.userId, scope.museumId, id, "read");
  } catch (error) {
    unstable_rethrow(error);
    notFound();
  }
  const owner = Boolean(scope);
  const memory = findMemoryDetails(id, !owner, scope?.museumId);
  if (!memory) notFound();
  if (!owner) return <MemoryExhibition memory={memory} visitor />;
  const year = query.year === memory.eventDate?.slice(0, 4) ? query.year : undefined;
  const candidates = listMemoryChoices(getDatabase(), scope.museumId);
  const sequence = year ? listMemoryChoices(getDatabase(), scope.museumId, year) : candidates;
  const index = sequence.findIndex((item) => item.id === memory.id);
  const previous = sequence[index - 1];
  const next = sequence[index + 1];
  const page = Math.floor(index / galleryPageSize) + 1;
  const imagePath = memory.coverKey ? imageStorage.resolve(memory.coverKey).publicPath : null;
  const viewerImages = memory.images.map((image) => ({
    id: image.id,
    src: imageStorage.resolve(image.storageKey).publicPath,
    alt: image.altText,
    exhibitTitle: image.exhibitTitle,
    exhibitDescription: image.exhibitDescription,
  }));
  const stages = listActiveStages(false, scope!.museumId);
  const exhibitPhotos = listUploadedPhotosByIds(memory.images.map((image) => image.photoId));
  const catalogById = new Map(exhibitPhotos.map((photo) => [photo.id, photo]));
  const exhibits = memory.images.map((image) => ({
    photoId: image.photoId,
    name: catalogById.get(image.photoId)?.originalName ?? copy.exhibits.unnamed,
    src: imageStorage.resolve(image.storageKey).publicPath,
    isCover: image.isCover,
    exhibitTitle: image.exhibitTitle,
    exhibitDescription: image.exhibitDescription,
  }));
  const libraryPage = queryWorkspacePhotoCatalog({ source: "library", limit: 24 }, scope!.museumId);
  const libraryPhotos = libraryPage.items.map((photo) => ({
    id: photo.id,
    name: photo.originalName,
    src: imageStorage.resolve(photo.optimizedStorageKey).publicPath,
    hasOriginal: Boolean(photo.originalStorageKey),
    libraryMember: photo.libraryMember,
    activeMemoryCount: photo.activeMemoryCount,
    memoryTitles: photo.memoryTitles,
    stageIds: photo.stageIds,
  }));

  return (
    <article className="exhibition">
      <header key={memory.id} className="exhibition-opening section-shell">
        <div className="exhibition-title-block">
          <p className="eyebrow">{copy.exhibition.label}</p>
          <p className="exhibition-stage">{memory.stageTitle ?? copy.common.uncategorized}</p>
          <h1>{memory.title}</h1>
          {memory.eventDate && (
            <p className="memory-event-date">
              发生于 <time dateTime={memory.eventDate}>{memory.eventDate}</time>
            </p>
          )}
          <MemoryAttribution memory={memory} />
          <MemorySavedNotice
            userId={scope.userId}
            museumId={scope.museumId}
            id={memory.id}
            stageTitle={memory.stageTitle}
            count={memory.images.length}
          />
        </div>
        {imagePath ? (
          <figure className="exhibition-hero">
            <img
              className="exhibition-image"
              src={imageVariantUrl(imagePath, "preview")}
              alt={memory.title}
            />
            <figcaption>ARCHIVE · {memory.createdAt.slice(0, 10)}</figcaption>
          </figure>
        ) : null}
      </header>
      <section className="story-hall section-shell">
        <div className="story-label">
          <span>01</span>
          <h2>{copy.exhibition.story}</h2>
        </div>
        <p>{memory.story}</p>
        <a href="#new-note" className="story-note-link">
          写下今天的感受 ↓
        </a>
      </section>
      {memory.images.length > 0 ? (
        <section className="exhibition-section exhibition-gallery-section section-shell">
          <div className="exhibition-section-heading">
            <span>02</span>
            <h2>{copy.exhibition.gallery}</h2>
            <p>{copy.common.imageCount(memory.images.length)}</p>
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
      <MemoryVersionProvider key={memory.id} initialVersion={memory.version}>
        <section className="exhibition-section later-notes-hall section-shell">
          <div className="exhibition-section-heading">
            <span>03</span>
            <h2>{copy.exhibition.laterNotes}</h2>
          </div>
          <div className="later-notes-body">
            {memory.laterNotes.length > 0 ? (
              <div className="later-notes-list">
                {memory.laterNotes.map((note) => (
                  <article className="later-note" key={note.id}>
                    <time>
                      {new Intl.DateTimeFormat("zh-CN", { dateStyle: "long" }).format(
                        new Date(note.createdAt),
                      )}
                    </time>
                    <p>{note.content}</p>
                    <p className="field-help">作者：{note.authorDisplayName || "历史作者未知"}</p>
                  </article>
                ))}
              </div>
            ) : (
              <p className="quiet-empty">多年以后再看这一刻，你又想起了什么？</p>
            )}
            <LaterNoteComposer
              userId={scope.userId}
              memoryId={memory.id}
              museumId={scope.museumId}
            />
          </div>
        </section>
        {memory.relatedMemories.length > 0 ? (
          <section className="exhibition-section">
            <div className="section-shell">
              <div className="exhibition-section-heading">
                <span>04</span>
                <h2>{copy.exhibition.related}</h2>
              </div>
              <div className="memory-grid related-memory-grid">
                {memory.relatedMemories.map((related) => (
                  <MemoryCard key={related.id} memory={related} museumId={scope?.museumId} />
                ))}
              </div>
            </div>
          </section>
        ) : null}
        {index >= 0 && (
          <nav className="exhibition-pager section-shell" aria-label="连续翻阅记忆">
            <Link
              prefetch={false}
              className="pager-return"
              href={collectionUrl(scope.museumId, page, year, memory.id)}
            >
              返回{year ? `${year} 年馆藏` : "全部馆藏"} · {index + 1} / {sequence.length}
            </Link>
            {previous && (
              <Link
                rel="prev"
                href={exhibitionUrl(scope.museumId, previous.id, year)}
                prefetch={false}
              >
                <small>← 上一段</small>
                {previous.title}
              </Link>
            )}
            {next && (
              <Link rel="next" href={exhibitionUrl(scope.museumId, next.id, year)} prefetch={false}>
                <small>下一段 →</small>
                {next.title}
              </Link>
            )}
          </nav>
        )}
        <footer className="exhibition-stage-hall">
          <div className="section-shell">
            <p>{copy.exhibition.stage}</p>
            {memory.stageId ? (
              <Link href={memoryMuseumUrl(`/stages/${memory.stageId}`, scope!.museumId)}>
                {memory.stageTitle} <span>→</span>
              </Link>
            ) : (
              <strong>{copy.common.uncategorized}</strong>
            )}
          </div>
        </footer>
        <section className="section-shell exhibition-management">
          <MemoryManagement
            memory={memory}
            museumId={scope!.museumId}
            canManagePublication={scope?.role === "owner"}
            currentUserId={scope!.userId}
            trashedNotes={listScopedTrashedLaterNotes(getDatabase(), scope!, memory.id)}
            candidates={candidates}
            stages={stages}
            exhibits={exhibits}
            libraryPhotos={libraryPhotos}
            libraryNextCursor={libraryPage.nextCursor}
          />
        </section>
      </MemoryVersionProvider>
    </article>
  );
}
