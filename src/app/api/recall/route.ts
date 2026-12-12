import { NextResponse } from "next/server";
import { getDatabase } from "@/data/database";
import { recallInMuseum } from "@/data/memory-repository";
import { memoryRequestScope } from "@/memory-request-scope";
import { apiErrorResponse } from "@/http/api-error";
export const runtime = "nodejs";
export async function GET(request: Request) {
  try {
    const { museumId } = await memoryRequestScope(request);
    const memory = recallInMuseum(getDatabase(), museumId);
    return NextResponse.json({ memory }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiErrorResponse(error, "recall-memory");
  }
}
