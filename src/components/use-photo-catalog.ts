"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listPhotos } from "../client/photo-api.ts";
import type {
  PhotoCatalogQuery,
  PhotoSource,
  PhotoUsageFilter,
  WorkspacePhotoView,
} from "../contracts/photo.ts";

export interface PhotoCatalogFilters {
  source: PhotoSource;
  usageFilter: PhotoUsageFilter;
  memoryQuery: string;
  stageId: string;
}

export function createPhotoCatalogQuery(
  filters: PhotoCatalogFilters,
  cursor: string | null,
  limit: number,
): PhotoCatalogQuery {
  return {
    source: filters.source,
    usage: filters.usageFilter,
    query: filters.memoryQuery,
    stageId: filters.stageId,
    cursor,
    limit,
  };
}

export function photoCatalogKey(filters: PhotoCatalogFilters): string {
  return JSON.stringify([
    filters.source,
    filters.usageFilter,
    filters.memoryQuery,
    filters.stageId,
  ]);
}

export function usePhotoCatalog({
  initialPhotos,
  initialSource,
  initialNextCursor,
  pageSize = 24,
}: {
  initialPhotos: WorkspacePhotoView[];
  initialSource: PhotoSource;
  initialNextCursor: string | null;
  pageSize?: number;
}) {
  const initialRequest = useRef(true);
  const active = useRef<AbortController | null>(null);
  const [photos, setPhotos] = useState(initialPhotos);
  const [nextCursor, setNextCursor] = useState(initialNextCursor);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [source, setSource] = useState<PhotoSource>(initialSource);
  const [usageFilter, setUsageFilter] = useState<PhotoUsageFilter>("all");
  const [memoryQuery, setMemoryQuery] = useState("");
  const [stageId, setStageId] = useState("");
  const filters = useMemo(
    () => ({ source, usageFilter, memoryQuery, stageId }),
    [memoryQuery, source, stageId, usageFilter],
  );
  const queryKey = photoCatalogKey(filters);
  const catalogQuery = useMemo(
    () => createPhotoCatalogQuery(filters, null, pageSize),
    [filters, pageSize],
  );

  const loadPhotos = useCallback(
    async (cursor: string | null, append: boolean) => {
      active.current?.abort();
      const controller = new AbortController();
      active.current = controller;
      const { signal } = controller;
      setLoading(true);
      setLoadFailed(false);
      try {
        const page = await listPhotos(createPhotoCatalogQuery(filters, cursor, pageSize), signal);
        if (signal.aborted) return;
        setPhotos((current) => (append ? [...current, ...page.items] : page.items));
        setNextCursor(page.nextCursor);
      } catch {
        if (!signal.aborted) {
          setLoadFailed(true);
        }
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [filters, pageSize],
  );

  useEffect(() => {
    if (initialRequest.current) {
      initialRequest.current = false;
      return () => active.current?.abort();
    }
    setPhotos([]);
    setNextCursor(null);
    setLoading(true);
    const timer = window.setTimeout(
      () => void loadPhotos(null, false),
      filters.source === "library" && filters.memoryQuery.trim() ? 220 : 0,
    );
    return () => {
      window.clearTimeout(timer);
      active.current?.abort();
    };
  }, [loadPhotos, filters]);

  const reportLoadFailure = useCallback(() => setLoadFailed(true), []);

  const loadMore = useCallback(() => {
    if (!nextCursor || loading) return;
    void loadPhotos(nextCursor, true);
  }, [loadPhotos, loading, nextCursor]);

  return {
    catalogQuery,
    filters,
    loadFailed,
    loading,
    loadMore,
    memoryQuery,
    nextCursor,
    photos,
    queryKey,
    reportLoadFailure,
    setMemoryQuery,
    setPhotos,
    setSource,
    setStageId,
    setUsageFilter,
    source,
    stageId,
    usageFilter,
  };
}
