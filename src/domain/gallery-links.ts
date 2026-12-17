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
