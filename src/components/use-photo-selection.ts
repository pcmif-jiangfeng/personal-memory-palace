"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { listPhotoIds } from "../client/photo-api.ts";
import type { PhotoCatalogQuery } from "../contracts/photo.ts";
import {
  addPhotoSelection,
  removePhotoSelections,
  replacePhotoSelection,
  togglePhotoSelection,
} from "./photo-selection.ts";

export function usePhotoSelection(catalogQuery: PhotoCatalogQuery, reportLoadFailure: () => void) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [selectingAll, setSelectingAll] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), [catalogQuery]);
  const cancelPending = useCallback(() => {
    pending.current?.abort();
  }, []);

  const togglePhoto = useCallback(
    (photoId: string) => {
      cancelPending();
      setSelected((current) => togglePhotoSelection(current, photoId));
    },
    [cancelPending],
  );

  const selectPhoto = useCallback(
    (photoId: string) => {
      cancelPending();
      setSelected((current) =>
        current.has(photoId) ? current : addPhotoSelection(current, photoId),
      );
    },
    [cancelPending],
  );

  const clearSelection = useCallback(() => {
    cancelPending();
    setSelected(new Set());
  }, [cancelPending]);

  const removePhotoFromSelection = useCallback(
    (photoId: string) => {
      cancelPending();
      setSelected((current) => removePhotoSelections(current, [photoId]));
    },
    [cancelPending],
  );

  const removePhotosFromSelection = useCallback(
    (photoIds: Iterable<string>) => {
      cancelPending();
      setSelected((current) => removePhotoSelections(current, photoIds));
    },
    [cancelPending],
  );

  const selectAllFilteredPhotos = useCallback(async () => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setSelectingAll(true);
    try {
      const ids = await listPhotoIds(catalogQuery, controller.signal);
      if (!controller.signal.aborted) setSelected(replacePhotoSelection(ids));
    } catch {
      if (!controller.signal.aborted) reportLoadFailure();
    } finally {
      pending.current = null;
      setSelectingAll(false);
    }
  }, [catalogQuery, reportLoadFailure]);

  return {
    clearSelection,
    removePhotoFromSelection,
    removePhotosFromSelection,
    selectAllFilteredPhotos,
    selected,
    selectingAll,
    selectPhoto,
    togglePhoto,
  };
}
