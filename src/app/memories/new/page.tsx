import { MemoryEditor } from "@/components/memory-editor";
import { memoryDraftKey } from "@/client/memory-draft";
import { PageIntro } from "@/components/page-intro";
import { listActiveStages } from "@/data/memory-repository";
import { listMemoryChoices } from "@/data/memory-repository";
import { getDatabase } from "@/data/database";
import { readDraft } from "@/data/memory-drafts";
import { memoryPageScope } from "@/memory-page-scope";
import { listUploadedPhotosByIds } from "@/data/photo-repository";
import { copy } from "@/i18n/zh-CN";
import { imageStorage } from "@/storage/local-image-storage";
import { unstable_rethrow, notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function MemoryEditorPage({
  searchParams,
}: {
  searchParams: Promise<{
    photos?: string | string[];
    museumId?: string;
    prompt?: string;
    draft?: string;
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
  if (!scope) notFound();
  const rawPhotoIds = Array.isArray(params.photos)
    ? params.photos.join(",")
    : (params.photos ?? "");
  const saved =
    typeof params.draft === "string" ? readDraft(getDatabase(), scope, params.draft) : null;
  if (params.draft !== undefined && !saved) notFound();
  const selectedIds = saved?.content.photoIds ?? rawPhotoIds.split(",").filter(Boolean);
  const photos = listUploadedPhotosByIds(selectedIds, scope.museumId).map((photo) => ({
    id: photo.id,
    name: photo.originalName,
    src: imageStorage.resolve(photo.optimizedStorageKey).publicPath,
  }));
  const draftKey =
    memoryDraftKey(scope.userId, scope.museumId, selectedIds) +
    (saved ? `:${saved.id}:${saved.version}` : "");
  return (
    <section className="section-shell skeleton-page">
      <PageIntro title={copy.editor.title} description={copy.editor.description} />
      <MemoryEditor
        key={draftKey}
        draftKey={draftKey}
        saved={saved}
        authorId={scope.userId}
        storyHint={
          typeof params.prompt === "string" && /^\d+$/.test(params.prompt)
            ? copy.gallery.storyQuestions[Number(params.prompt)]
            : undefined
        }
        museumId={scope.museumId}
        photos={photos}
        stages={listActiveStages(false, scope.museumId)}
        memories={listMemoryChoices(getDatabase(), scope.museumId)}
      />
    </section>
  );
}
