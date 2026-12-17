"use client";

import { useEffect, useRef } from "react";

const receiptKey = "palace:just-created";

export function markMemorySaved(authorId: string, museumId: string, id: string) {
  try {
    sessionStorage.setItem(receiptKey, JSON.stringify([authorId, museumId, id]));
  } catch {
    // The memory is already saved even if browser storage is disabled.
  }
}

export function MemorySavedNotice({
  userId,
  museumId,
  id,
  stageTitle,
  count,
}: {
  userId: string;
  museumId: string;
  id: string;
  stageTitle: string | null;
  count: number;
}) {
  const notice = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const element = notice.current;
    if (!element) return;
    try {
      if (sessionStorage.getItem(receiptKey) !== JSON.stringify([userId, museumId, id])) return;
      sessionStorage.removeItem(receiptKey);
    } catch {
      return;
    }
    element.textContent = stageTitle
      ? `这段记忆和 ${count} 张照片，已收藏在「${stageTitle}」。`
      : `这段记忆和 ${count} 张照片，已收藏在这座博物馆。`;
  }, [userId, museumId, id, stageTitle, count]);
  return <p ref={notice} className="memory-saved-notice" role="status" />;
}
