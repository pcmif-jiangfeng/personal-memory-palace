import { museumVisitPath } from "./museum-visit.ts";

export function collectionUrl(museumId: string, page: number, year?: string, memoryId?: string) {
  const query = new URLSearchParams({ museumId });
  if (year) query.set("year", year);
  if (page > 1) query.set("page", String(page));
  const anchor = memoryId ? `memory-${encodeURIComponent(memoryId)}` : "collection";
  return `/?${query}#${anchor}`;
}

export function exhibitionUrl(museumId: string, memoryId: string, year?: string) {
  const query = new URLSearchParams({ museumId });
  if (year) query.set("year", year);
  return `/memories/${encodeURIComponent(memoryId)}?${query}`;
}

export type TourScope = { museumId: string; token?: never } | { token: string; museumId?: never };

export function hallUrl(scope: TourScope, chapter?: string, room = 1) {
  const query = new URLSearchParams();
  const base = scope.token !== undefined ? museumVisitPath(scope.token) + "/hall" : "/hall";
  if (scope.museumId !== undefined) query.set("museumId", scope.museumId);
  if (chapter) query.set("chapter", chapter);
  if (room > 1) query.set("room", String(room));
  return query.size ? base + "?" + query : base;
}

export function tourLinks(scope: TourScope) {
  if (scope.token !== undefined) {
    const base = museumVisitPath(scope.token);
    return {
      home: base,
      collection: base + "#collection",
      memory: (id: string) => museumVisitPath(scope.token, "memories", id),
      stage: (id: string) => museumVisitPath(scope.token, "stages", id),
    };
  }
  const query = "?museumId=" + encodeURIComponent(scope.museumId);
  return {
    home: "/" + query,
    collection: collectionUrl(scope.museumId, 1),
    memory: (id: string) => exhibitionUrl(scope.museumId, id),
    stage: (id: string) => "/stages/" + encodeURIComponent(id) + query,
  };
}
