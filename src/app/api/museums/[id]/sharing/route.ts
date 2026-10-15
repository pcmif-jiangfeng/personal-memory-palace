import { NextResponse } from "next/server";
import { currentUser } from "@/user-auth";
import { getDatabase } from "@/data/database";
import { configureMuseumVisitInDatabase } from "@/application/museum-sharing";
import { museumVisitPath } from "@/domain/museum-visit";
import { apiErrorResponse, sameOriginRequiredResponse } from "@/http/api-error";

export const runtime = "nodejs";

async function configure(request: Request, params: Promise<{ id: string }>, enabled: boolean) {
  const originError = sameOriginRequiredResponse(request);
  if (originError) return originError;
  try {
    const { id } = await params;
    const user = await currentUser();
    const token = configureMuseumVisitInDatabase(getDatabase(), user?.id ?? null, id, enabled);
    return NextResponse.json(
      { url: token ? museumVisitPath(token) : null },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return apiErrorResponse(error, "configure-museum-sharing");
  }
}

export function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return configure(request, params, true);
}

export function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return configure(request, params, false);
}
