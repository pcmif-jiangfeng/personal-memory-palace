import { MemoryCard } from "@/components/memory-card";
import { randomInt } from "node:crypto";
import { PageIntro } from "@/components/page-intro";
import { StageCard } from "@/components/stage-card";
import { StageCarousel } from "@/components/stage-carousel";
import Link from "next/link";
import { getDatabase, getDataset } from "@/data/database";
import { listDrafts } from "@/data/memory-drafts";
import { museumToday } from "@/domain/memory-date";
import {
  galleryOverview,
  listAnniversaries,
  galleryPageSize,
  listMemorySummariesInMuseumInDatabase,
} from "@/data/memory-repository";
import { copy } from "@/i18n/zh-CN";
import { imageStorage } from "@/storage/local-image-storage";
import { imageVariantUrl } from "@/components/image-variant-url";
import { TimeGear } from "@/components/time-gear";
import { StoryPhoto } from "@/components/story-photo";
import { listStoryPhotosInDatabase } from "@/data/photo-repository";
import { memoryPageScope } from "@/memory-page-scope";
import { unstable_rethrow, notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function LifeGalleryPage({
  searchParams,
}: {
  searchParams: Promise<{ museumId?: string; page?: string }>;
}) {
  const params = await searchParams;
  let scope;
  try {
    scope = await memoryPageScope(params.museumId);
  } catch (error) {
    unstable_rethrow(error);
    notFound();
  }
  const requested = Number(params.page);
  const page =
    Number.isSafeInteger(requested * galleryPageSize) &&
    Number.isInteger(requested) &&
    requested > 0
      ? requested
      : 1;
  const { stages, featured } = galleryOverview(getDatabase(), scope.museumId);
  const drafts = page === 1 ? listDrafts(getDatabase(), scope) : [];
  const today = museumToday();
  const anniversaries = page === 1 ? listAnniversaries(getDatabase(), scope.museumId, today) : [];
  const storyPhotos =
    page === 1
      ? listStoryPhotosInDatabase(getDatabase(), scope.museumId).map(({ id, key }) => ({
          id,
          src: imageVariantUrl(imageStorage.resolve(key).publicPath),
        }))
      : [];
  const memories = listMemorySummariesInMuseumInDatabase(getDatabase(), scope.museumId, false, "", {
    offset: (page - 1) * galleryPageSize,
  });
  const pageUrl = (number: number) =>
    `/?museumId=${encodeURIComponent(scope.museumId)}&page=${number}#collection`;

  return (
    <>
      <section className="museum-hero section-shell">
        <div className="museum-hero-copy">
          {getDataset() === "demo" ? <span className="demo-badge">{copy.common.demo}</span> : null}
          <PageIntro
            eyebrow={copy.gallery.eyebrow}
            title={copy.gallery.title}
            description={copy.gallery.intro}
          />
          <Link
            className="text-link"
            href={`/workspace?museumId=${encodeURIComponent(scope.museumId)}`}
          >
            {copy.gallery.startMemory}
          </Link>
          {drafts.length > 0 && (
            <details className="private-drafts">
              <summary>继续写 · 我的私人草稿（{drafts.length}）</summary>
              {drafts.map((draft) => (
                <a
                  key={draft.id}
                  href={`/memories/new?museumId=${encodeURIComponent(scope.museumId)}&draft=${draft.id}`}
                >
                  <span>{draft.title.trim() || "未命名的记忆"}</span>
                  <small>{draft.count} 张照片</small>
                </a>
              ))}
            </details>
          )}
          <div className="archive-mark">
            <span>EST.</span>
            <strong>V1</strong>
            <span>{scope ? "PRIVATE ARCHIVE" : "PUBLIC EXHIBITION"}</span>
          </div>
        </div>
        {featured?.coverKey ? (
          <a
            className="museum-hero-art"
            href={`/memories/${featured.id}${scope ? `?museumId=${encodeURIComponent(scope.museumId)}` : ""}`}
          >
            <img
              src={imageVariantUrl(imageStorage.resolve(featured.coverKey).publicPath, "preview")}
              alt=""
              fetchPriority="high"
            />
            <span>
              <small>NOW EXHIBITING</small>
              {featured.title}
            </span>
          </a>
        ) : (
          <div className="museum-hero-art museum-hero-art-empty" />
        )}
      </section>
      {anniversaries.length > 0 && (
        <section className="anniversaries section-shell" aria-labelledby="anniversary-title">
          <div>
            <p className="eyebrow">
              {Number(today.slice(5, 7))} 月 {Number(today.slice(8))} 日
            </p>
            <h2 id="anniversary-title">往年今日</h2>
          </div>
          <div>
            {anniversaries.map((item) => (
              <a
                key={item.id}
                href={`/memories/${encodeURIComponent(item.id)}?museumId=${encodeURIComponent(scope.museumId)}`}
              >
                {item.coverKey && (
                  <img
                    loading="lazy"
                    alt=""
                    src={imageVariantUrl(imageStorage.resolve(item.coverKey).publicPath)}
                  />
                )}
                <div>
                  <time dateTime={item.eventDate}>
                    {Number(today.slice(0, 4)) - Number(item.eventDate.slice(0, 4))} 年前的今天
                  </time>
                  <h3>{item.title}</h3>
                </div>
                <span aria-hidden="true">→</span>
              </a>
            ))}
          </div>
        </section>
      )}
      {storyPhotos.length > 0 && (
        <StoryPhoto
          key={scope.museumId}
          museumId={scope.museumId}
          photos={storyPhotos}
          initialQuestion={randomInt(copy.gallery.storyQuestions.length)}
        />
      )}
      <section className="recall-section section-shell">
        <div>
          <p className="eyebrow">{copy.recall.eyebrow}</p>
          <h2>{copy.recall.title}</h2>
          <p>{copy.recall.description}</p>
        </div>
        <TimeGear museumId={scope.museumId} />
      </section>
      <section className="stage-gallery section-shell" id="stage-shelf">
        <header className="section-heading">
          <div>
            <p>{copy.gallery.stagesKicker}</p>
            <h2>{copy.gallery.stages}</h2>
          </div>
          <p>{copy.gallery.stagesIntro}</p>
        </header>
        <StageCarousel itemCount={stages.length}>
          {stages.map((stage, index) => (
            <StageCard
              key={stage.id}
              stage={stage}
              index={index}
              owner={Boolean(scope)}
              museumId={scope?.museumId}
            />
          ))}
        </StageCarousel>
      </section>
      <section id="collection" className="section-shell collection-section">
        <header className="section-heading">
          <div>
            <p>{copy.gallery.memoriesKicker}</p>
            <h2>{copy.gallery.memories}</h2>
          </div>
          <p>{copy.gallery.memoriesIntro}</p>
        </header>
        <div className="memory-grid">
          {memories.slice(0, galleryPageSize).map((memory) => (
            <MemoryCard key={memory.id} memory={memory} museumId={scope?.museumId} />
          ))}
        </div>
        {(page > 1 || memories.length > galleryPageSize) && (
          <nav aria-label="记忆翻页" className="section-heading">
            {page > 1 && (
              <Link className="text-link" href={pageUrl(page - 1)}>
                上一页
              </Link>
            )}
            {memories.length > galleryPageSize && (
              <Link className="text-link" href={pageUrl(page + 1)}>
                下一页
              </Link>
            )}
          </nav>
        )}
      </section>
    </>
  );
}
