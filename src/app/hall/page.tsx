import { notFound, unstable_rethrow } from "next/navigation";
import { memoryPageScope } from "@/memory-page-scope";
import { memberGalleryProfile } from "@/data/museum-profile";
import { getDatabase } from "@/data/database";
import { MuseumHall, type HallQuery } from "./museum-hall";

export const dynamic = "force-dynamic";

export default async function HallPage({
  searchParams,
}: {
  searchParams: Promise<HallQuery & { museumId?: string }>;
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
  return (
    <MuseumHall
      params={params}
      museumId={museumId}
      name={profile.name}
      audience={{ userId: scope.userId }}
    />
  );
}
