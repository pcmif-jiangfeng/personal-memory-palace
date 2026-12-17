import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDatabase } from "@/data/database";
import { galleryPageSize } from "@/data/memory-repository";
import {
  listMuseumVisitContentInDatabase,
  readMuseumVisitMemoryInDatabase,
} from "@/data/museum-visit";
import { museumVisitPath, museumVisitImageUrl } from "@/domain/museum-visit";
import { MemoryCard } from "@/components/memory-card";
import { MemoryExhibition } from "@/components/memory-exhibition";
import { StageCard } from "@/components/stage-card";
import { StageCarousel } from "@/components/stage-carousel";
import { PageIntro } from "@/components/page-intro";
import { TourPass } from "@/components/tour-pass";
import { TimeGear } from "@/components/time-gear";
import { imageStorage } from "@/storage/local-image-storage";
import { imageVariantUrl } from "@/components/image-variant-url";
import { copy } from "@/i18n/zh-CN";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default async function MuseumVisitPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string; path?: string[] }>;
  searchParams: Promise<{ q?: string | string[]; page?: string }>;
}) {
  const { token, path = [] } = await params;
  const { q: query, page: rawPage } = await searchParams;
  const requested = Number(rawPage);
  const page =
    Number.isInteger(requested) &&
    requested > 0 &&
    Number.isSafeInteger(requested * galleryPageSize)
      ? requested
      : 1;
  const offset = (page - 1) * galleryPageSize;
  const q = typeof query === "string" ? query.trim().slice(0, 200) : "";
  function pagination(hasNext: boolean) {
    const href = (n: number) => `?page=${n}${q ? "&q=" + encodeURIComponent(q) : ""}#collection`;
    if (page === 1 && !hasNext) return null;
    return (
      <nav className="section-heading" aria-label="记忆翻页">
        {page > 1 && <Link href={href(page - 1)}>上一页</Link>}
        {hasNext && <Link href={href(page + 1)}>下一页</Link>}
      </nav>
    );
  }
  if (path.length) {
    if (path.length !== 2) notFound();
    const [section, id] = path;
    if (section === "memories") {
      const memory = readMuseumVisitMemoryInDatabase(getDatabase(), token, id);
      if (!memory) notFound();
      const base = museumVisitPath(token);
      return (
        <>
          <p className="section-shell">
            <Link href={base}>{copy.museumShare.back}</Link> · {copy.museumShare.visitor}
          </p>
          <MemoryExhibition memory={memory} visitor museumShareToken={token} />
        </>
      );
    }
    if (section !== "stages") notFound();
    const content = listMuseumVisitContentInDatabase(getDatabase(), token, "", offset, id);
    if (!content) notFound();
    const base = museumVisitPath(token);
    const stage = content.stages.find((stage) => stage.id === id);
    if (!stage) notFound();
    const memories = content.memories;
    return (
      <section className="stage-view section-shell">
        <Link href={base}>{copy.museumShare.back}</Link>
        <header className="stage-view-header">
          <PageIntro title={stage.title} description={stage.description} />
          <TourPass token={token} chapter={stage.id}>
            漫游本章
          </TourPass>
        </header>
        <div className="memory-grid" id="collection">
          {memories.map((memory) => (
            <MemoryCard key={memory.id} memory={memory} museumShareToken={token} />
          ))}
        </div>
        {pagination(content.hasNext)}
      </section>
    );
  }
  const content = listMuseumVisitContentInDatabase(getDatabase(), token, q, offset);
  if (!content) notFound();
  const base = museumVisitPath(token);
  const featured = content.memories.find((memory) => memory.coverKey);
  return (
    <>
      <section className="museum-hero section-shell">
        <div className="museum-hero-copy">
          <PageIntro
            eyebrow={copy.museumShare.visitor}
            title={content.museum.name}
            description={content.museum.description || copy.gallery.intro}
          />
          <TourPass token={token}>漫游大厅</TourPass>
          <div className="archive-mark">
            <span>PUBLIC EXHIBITION</span>
          </div>
        </div>
        {featured?.coverKey ? (
          <Link className="museum-hero-art" href={museumVisitPath(token, "memories", featured.id)}>
            <img
              src={imageVariantUrl(
                museumVisitImageUrl(imageStorage.resolve(featured.coverKey).publicPath, token),
                "preview",
              )}
              fetchPriority="high"
              alt=""
            />
            <span>
              <small>NOW EXHIBITING</small>
              {featured.title}
            </span>
          </Link>
        ) : (
          <div className="museum-hero-art museum-hero-art-empty" />
        )}
      </section>
      <section className="recall-section section-shell">
        <div>
          <p className="eyebrow">{copy.recall.eyebrow}</p>
          <h2>{copy.recall.title}</h2>
          <p>{copy.recall.description}</p>
        </div>
        <TimeGear owner={false} museumVisit={{ token, memoryIds: content.recallMemoryIds }} />
      </section>
      <section className="stage-gallery section-shell" id="stage-shelf">
        <header className="section-heading">
          <h2>{copy.gallery.stages}</h2>
        </header>
        <StageCarousel itemCount={content.stages.length}>
          {content.stages.map((stage, index) => (
            <StageCard
              key={stage.id}
              stage={stage}
              index={index}
              owner={false}
              museumShareToken={token}
            />
          ))}
        </StageCarousel>
      </section>
      <section className="section-shell collection-section" id="collection">
        <Form key={q} prefetch={false} action={base} id="visit-search" className="search-form">
          <label htmlFor="museum-visit-query">{copy.museumShare.search}</label>
          <input id="museum-visit-query" type="search" name="q" defaultValue={q} maxLength={200} />
          <button className="button-secondary" type="submit">
            {copy.nav.search}
          </button>
        </Form>
        <div className="memory-grid">
          {content.memories.map((memory) => (
            <MemoryCard key={memory.id} memory={memory} museumShareToken={token} />
          ))}
        </div>
        {!content.memories.length ? <p className="quiet-empty">{copy.museumShare.empty}</p> : null}
        {pagination(content.hasNext)}
      </section>
    </>
  );
}
