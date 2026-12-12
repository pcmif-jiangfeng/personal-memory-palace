"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { recallMemory } from "@/client/memory-api";
import { memoryMuseumUrl } from "@/client/memory-museum-url";
import { copy } from "@/i18n/zh-CN";
import { museumVisitPath } from "@/domain/museum-visit";

type RecallStatus = "idle" | "spinning" | "empty" | "error";

export function TimeGear({
  museumId,
  museumVisit,
}:
  | { museumId: string; museumVisit?: never; owner?: true }
  | {
      museumId?: never;
      owner: false;
      museumVisit: { token: string; memoryIds: string[] };
    }) {
  const router = useRouter();
  const feedbackId = useId();
  const requestInFlight = useRef(false);
  const [status, setStatus] = useState<RecallStatus>("idle");
  const busy = status === "spinning";

  async function recall() {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    setStatus("spinning");
    try {
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const ritualDelay = reduceMotion
        ? Promise.resolve()
        : new Promise<void>((resolve) => window.setTimeout(resolve, 650));
      const [memory] = await Promise.all([
        museumVisit
          ? Promise.resolve(
              museumVisit.memoryIds.length
                ? {
                    id: museumVisit.memoryIds[
                      Math.floor(Math.random() * museumVisit.memoryIds.length)
                    ],
                  }
                : null,
            )
          : recallMemory(),
        ritualDelay,
      ]);
      if (memory?.id) {
        router.push(
          museumVisit
            ? museumVisitPath(museumVisit.token, "memories", memory.id)
            : memoryMuseumUrl(`/memories/${encodeURIComponent(memory.id)}`, museumId),
        );
        return;
      }
      setStatus("empty");
    } catch {
      setStatus("error");
    } finally {
      requestInFlight.current = false;
    }
  }

  return (
    <div className="time-gear-experience">
      <button
        className={`time-gear${busy ? " is-spinning" : ""}`}
        onClick={() => void recall()}
        disabled={busy}
        aria-label={copy.recall.button}
        aria-describedby={status === "empty" || status === "error" ? feedbackId : undefined}
      >
        <span className="time-gear-ring" aria-hidden="true">
          ✦
        </span>
        <span>{busy ? copy.recall.spinning : copy.recall.button}</span>
      </button>
      {status === "empty" ? (
        <div id={feedbackId} className="time-gear-feedback" role="status">
          <strong>{copy.recall.emptyTitle}</strong>
          <p>{copy.recall.emptyDescription}</p>
          {!museumVisit && (
            <Link href={memoryMuseumUrl("/memories/new", museumId)}>{copy.recall.createFirst}</Link>
          )}
        </div>
      ) : null}
      {status === "error" ? (
        <p id={feedbackId} className="time-gear-feedback time-gear-error" role="alert">
          {copy.recall.failed}
        </p>
      ) : null}
    </div>
  );
}
