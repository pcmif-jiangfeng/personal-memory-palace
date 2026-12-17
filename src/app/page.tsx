import { MemoryCard } from "@/components/memory-card";
import { randomInt } from "node:crypto";
import { PageIntro } from "@/components/page-intro";
import { StageCard } from "@/components/stage-card";
import { StageCarousel } from "@/components/stage-carousel";
import Link from "next/link";
import { getDatabase, getDataset } from "@/data/database";
import { listDrafts } from "@/data/memory-drafts";
import { memberGalleryProfile } from "@/data/museum-profile";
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
  const db = getDatabase();
  const profile = memberGalleryProfile(db, scope.museumId);
  if (!profile) notFound();
  const { stages, featured, memoryCount } = galleryOverview(db, scope.museumId);
  const coverKey = profile.coverKey ?? featured?.coverKey;
  const drafts = page === 1 ? listDrafts(db, scope) : [];
  const today = museumToday();
  const anniversaries = page === 1 ? listAnniversaries(db, scope.museumId, today) : [];
  const storyPhotos =
    page === 1
      ? listStoryPhotosInDatabase(db, scope.museumId).map(({ id, key }) => ({
          id,
          src: imageVariantUrl(imageStorage.resolve(key).publicPath),
        }))
      : [];
  const memories = listMemorySummariesInMuseumInDatabase(db, scope.museumId, false, "", {
    offset: (page - 1) * galleryPageSize,
  });
  const pageUrl = (number: number) =>
    `/?museumId=${encodeURIComponent(scope.museumId)}&page=${number}#collection`;

  return (
    <>
      <section className="gallery-entrance section-shell">
        <div className="entrance-copy">
          {getDataset() === "demo" ? <span className="demo-badge">{copy.common.demo}</span> : null}
          <PageIntro
            eyebrow={copy.gallery.eyebrow}
            title={profile.name}
            description={
              profile.description || (memoryCount ? copy.gallery.intro : copy.gallery.firstMemory)
            }
          />
          <Link
            className="button-primary"
            href={`/workspace?museumId=${encodeURIComponent(scope.museumId)}`}
          >
            {copy.gallery.startMemory}
            <span aria-hidden="true">→</span>
          </Link>
          {drafts.length > 0 && (
            <details className="private-drafts" key={scope.museumId}>
              <summary>
                继续写 · 我的私人草稿（{drafts.length}）
                <span>{drafts[0].title.trim() || "未命名的记忆"}</span>
              </summary>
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
          {(memoryCount > 0 || stages.length > 0) && (
            <nav className="gallery-guide" aria-label="馆内导览">
              {anniversaries.length > 0 && <a href="#anniversaries">往年今日</a>}
              {memoryCount > 0 && <a href="#recall">时间齿轮</a>}
              {stages.length > 0 && <a href="#stage-shelf">{copy.gallery.stages}</a>}
              {memoryCount > 0 && <a href="#collection">{copy.gallery.memories}</a>}
            </nav>
          )}
        </div>
        {coverKey && (
          <figure className="entrance-print">
            <img
              src={imageVariantUrl(imageStorage.resolve(coverKey).publicPath, "preview")}
              alt={profile.coverKey ? "博物馆封面" : ""}
              fetchPriority="high"
            />
            <figcaption>
              {profile.coverKey || !featured ? (
                <span>
                  {stages.length} 个人生章节 · {memoryCount} 段记忆
                </span>
              ) : (
                <a
                  href={`/memories/${encodeURIComponent(featured.id)}?museumId=${encodeURIComponent(scope.museumId)}`}
                >
                  <small>最近入馆</small>
                  <span>{featured.title}</span>
                  <span aria-hidden="true">↗</span>
                </a>
              )}
            </figcaption>
          </figure>
        )}
      </section>
      {anniversaries.length > 0 && (
        <section
          id="anniversaries"
          className="anniversaries section-shell"
          aria-labelledby="anniversary-title"
        >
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
      <section id="recall" className="recall-section section-shell">
        <div>
          <p className="eyebrow">{copy.recall.eyebrow}</p>
          <h2>{copy.recall.title}</h2>
          <p>{copy.recall.description}</p>
        </div>
        <TimeGear museumId={scope.museumId} />
      </section>
      {stages.length > 0 && (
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
                owner
                museumId={scope.museumId}
              />
            ))}
          </StageCarousel>
        </section>
      )}
      {(memoryCount > 0 || page > 1) && (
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
              <MemoryCard key={memory.id} memory={memory} museumId={scope.museumId} />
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
      )}
    </>
  );
}
