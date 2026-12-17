import { NextResponse } from "next/server";
import { getDatabase } from "@/data/database";
import { deleteDraft, saveDraft } from "@/data/memory-drafts";
import { memoryRequestScope } from "@/memory-request-scope";
import { apiErrorResponse, sameOriginRequiredResponse } from "@/http/api-error";
import { parseCreateMemory, parseDraftDelete } from "@/http/schemas";

export async function POST(request: Request) {
  const rejected = sameOriginRequiredResponse(request);
  if (rejected) return rejected;
  try {
    const scope = await memoryRequestScope(request);
    const { draftRef, ...content } = await parseCreateMemory(request, true);
    return NextResponse.json(saveDraft(getDatabase(), scope, content, draftRef));
  } catch (error) {
    return apiErrorResponse(error, "save-memory-draft");
  }
}

export async function DELETE(request: Request) {
  const rejected = sameOriginRequiredResponse(request);
  if (rejected) return rejected;
  try {
    const scope = await memoryRequestScope(request);
    deleteDraft(getDatabase(), scope, await parseDraftDelete(request));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return apiErrorResponse(error, "delete-memory-draft");
  }
}
