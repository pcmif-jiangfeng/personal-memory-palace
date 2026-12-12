import { requestJson } from "./http-client.ts";

function readRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError("Expected an object");
  }
  return value as Record<string, unknown>;
}

function decodeAccessResponse(value: unknown): void {
  if (readRecord(value).ok !== true) {
    throw new TypeError("Expected a successful share access response");
  }
}

export function requestShareAccess(token: string, password: string): Promise<void> {
  return requestJson(
    "/api/share-access",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, password }),
    },
    decodeAccessResponse,
  );
}
