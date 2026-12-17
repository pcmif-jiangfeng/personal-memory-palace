import { getDatabase } from "@/data/database";
import { recallMuseumVisitInDatabase } from "@/data/museum-visit";

export const dynamic = "force-dynamic";
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const result = recallMuseumVisitInDatabase(getDatabase(), (await params).token);
  return Response.json(result, {
    status: result ? 200 : 404,
    headers: { "Cache-Control": "private, no-store" },
  });
}
