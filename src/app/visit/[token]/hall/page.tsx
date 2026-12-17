import { notFound } from "next/navigation";
import { getDatabase } from "@/data/database";
import { readMuseumVisitInDatabase } from "@/data/museum-visit";
import { MuseumHall, type HallQuery } from "@/app/hall/museum-hall";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };
export default async function VisitHall({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<HallQuery>;
}) {
  const { token } = await params;
  const query = await searchParams;
  const museum = readMuseumVisitInDatabase(getDatabase(), token);
  if (!museum) notFound();
  return <MuseumHall params={query} museumId={museum.id} name={museum.name} audience={{ token }} />;
}
