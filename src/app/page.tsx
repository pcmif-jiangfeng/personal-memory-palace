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
import { collectionUrl } from "@/domain/gallery-links";
import {
  galleryOverview,
  listAnniversaries,
  galleryPageSize,
  listMemorySummariesInMuseumInDatabase,
} from "@/data/memory-repository";
import { copy } from "@/i18n/zh-CN";
import { imageStorage } from "@/storage/local-image-storage";
import { imageVariantUrl } from "@/components/image-variant-url";
import { TourPass } from "@/components/tour-pass";
import { TimeGear } from "@/components/time-gear";
import { StoryPhoto } from "@/components/story-photo";
import { listStoryPhotosInDatabase } from "@/data/photo-repository";
import { memoryPageScope } from "@/memory-page-scope";
import { unstable_rethrow, notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function LifeGalleryPage({
  searchParams,
}: {
  searchParams: Promise<{ museumId?: string; page?: string; year?: string }>;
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
  const { stages, featured, memoryCount, years } = galleryOverview(db, scope.museumId);
  const year = params.year && years.includes(params.year) ? params.year : undefined;
  const coverKey = profile.coverKey ?? featured?.coverKey;
  const drafts = page === 1 ? listDrafts(db, scope) : [];
  const today = museumToday();
  const anniversaries = page === 1 ? listAnniversaries(db, scope.museumId, today) : [];
  const storyPhotos =
    page === 1
      ? listStoryPhotosInDatabase(db, scope).map(({ id, key }) => ({
          id,
          src: imageVariantUrl(imageStorage.resolve(key).publicPath, "preview"),
        }))
      : [];
  const memories = listMemorySummariesInMuseumInDatabase(db, scope.museumId, false, "", {
    eventYear: year,
    offset: (page - 1) * galleryPageSize,
  });

  return (
    <>
      <section className="gallery-entrance section-shell">
        <div className="entrance-copy">
          <div className="entrance-intro">
            {getDataset() === "demo" ? (
              <span className="demo-badge">{copy.common.demo}</span>
            ) : null}
            <PageIntro
              eyebrow={copy.gallery.eyebrow}
              title={profile.name}
              description={
                profile.description || (memoryCount ? copy.gallery.intro : copy.gallery.firstMemory)
              }
            />
            {memoryCount > 0 && !profile.coverKey && (
              <p className="entrance-inventory">
                <span>{stages.length} 个人生章节</span>
                <span>{memoryCount} 段记忆</span>
              </p>
            )}
          </div>
          {storyPhotos.length > 0 && (
            <StoryPhoto
              key={scope.museumId}
              museumId={scope.museumId}
              photos={storyPhotos}
              initialQuestion={randomInt(copy.gallery.storyQuestions.length)}
            />
          )}
          <div className="entrance-tools">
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
                  <Link
                    prefetch={false}
                    key={draft.id}
                    href={`/memories/new?museumId=${encodeURIComponent(scope.museumId)}&draft=${draft.id}`}
                  >
                    {draft.coverKey && (
                      <img
                        src={imageVariantUrl(imageStorage.resolve(draft.coverKey).publicPath)}
                        alt=""
                        loading="lazy"
                        width={56}
                        height={56}
                      />
                    )}
                    <span>{draft.title.trim() || "未命名的记忆"}</span>
                    <small>{draft.count} 张照片</small>
                  </Link>
                ))}
              </details>
            )}
          </div>
          <TourPass museumId={scope.museumId}>漫游大厅</TourPass>
          <nav className="gallery-guide" aria-label="馆内导览">
            {anniversaries.length > 0 && <a href="#anniversaries">往年今日</a>}
            {memoryCount > 0 && <a href="#recall">时间齿轮</a>}
            {stages.length > 0 && <a href="#stage-shelf">{copy.gallery.stages}</a>}
            {memoryCount > 0 && <a href="#collection">{copy.gallery.memories}</a>}
          </nav>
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
                <Link
                  prefetch={false}
                  href={`/memories/${encodeURIComponent(featured.id)}?museumId=${encodeURIComponent(scope.museumId)}`}
                >
                  <small>最近入馆</small>
                  <span>{featured.title}</span>
                  <span aria-hidden="true">↗</span>
                </Link>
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
              <Link
                prefetch={false}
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
              </Link>
            ))}
          </div>
        </section>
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
            <p>
              {year ? `沿着 ${year} 年的日子，从年初慢慢走到年末。` : copy.gallery.memoriesIntro}
            </p>
          </header>
          {years.length > 0 && (
            <nav className="collection-years" aria-label="按发生年份浏览">
              <span>发生年份</span>
              <Link
                prefetch={false}
                href={collectionUrl(scope.museumId, 1)}
                aria-current={!year ? "page" : undefined}
              >
                全部
              </Link>
              {years.map((value) => (
                <Link
                  prefetch={false}
                  key={value}
                  href={collectionUrl(scope.museumId, 1, value)}
                  aria-current={value === year ? "page" : undefined}
                >
                  {value}
                </Link>
              ))}
            </nav>
          )}
          {memories.length === 0 && (
            <p className="quiet-empty">
              这一页已没有记忆。
              <Link prefetch={false} className="text-link" href={collectionUrl(scope.museumId, 1)}>
                回到全部馆藏
              </Link>
            </p>
          )}
          <div className="memory-grid">
            {memories.slice(0, galleryPageSize).map((memory) => (
              <MemoryCard
                key={memory.id}
                memory={memory}
                museumId={scope.museumId}
                eventDate={memory.eventDate}
                inCollection
              />
            ))}
          </div>
          {(page > 1 || memories.length > galleryPageSize) && (
            <nav aria-label="记忆翻页" className="section-heading">
              {page > 1 && (
                <Link
                  prefetch={false}
                  className="text-link"
                  href={collectionUrl(scope.museumId, page - 1, year)}
                >
                  上一页
                </Link>
              )}
              {memories.length > galleryPageSize && (
                <Link
                  prefetch={false}
                  className="text-link"
                  href={collectionUrl(scope.museumId, page + 1, year)}
                >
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
