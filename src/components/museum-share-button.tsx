"use client";

import { useState } from "react";
import { requestJson } from "@/client/http-client";
import { museumVisitPath } from "@/domain/museum-visit";
import { copy } from "@/i18n/zh-CN";

export function MuseumShareButton({
  museumId,
  canManage,
  visitToken,
}: {
  museumId: string | null;
  canManage: boolean;
  visitToken: string | null;
}) {
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  if (!visitToken && !museumId) return null;

  async function share() {
    if (busy) return;
    setBusy(true);
    try {
      const path = visitToken
        ? museumVisitPath(visitToken)
        : await requestJson(
            `/api/museums/${encodeURIComponent(museumId!)}/sharing`,
            { method: "POST" },
            (payload) => {
              if (
                !payload ||
                typeof payload !== "object" ||
                !("url" in payload) ||
                typeof payload.url !== "string" ||
                !/^\/visit\/[A-Za-z0-9_-]{43}$/.test(payload.url)
              )
                throw new TypeError("Invalid Museum share response");
              return payload.url;
            },
          );
      const nextUrl = new URL(path, window.location.origin).href;
      setUrl(nextUrl);
      try {
        await navigator.clipboard.writeText(nextUrl);
        setMessage(copy.museumShare.copied);
      } catch {
        setMessage(copy.museumShare.manual);
      }
    } catch {
      setMessage(copy.museumShare.failed);
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (busy || !museumId) return;
    setBusy(true);
    try {
      await requestJson(
        `/api/museums/${encodeURIComponent(museumId)}/sharing`,
        { method: "DELETE" },
        (payload) => {
          if (
            !payload ||
            typeof payload !== "object" ||
            !("url" in payload) ||
            payload.url !== null
          )
            throw new TypeError("Invalid Museum share response");
        },
      );
      setUrl("");
      setMessage(copy.museumShare.revoked);
    } catch {
      setMessage(copy.museumShare.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        className="site-share-button"
        type="button"
        disabled={busy || (!visitToken && !canManage)}
        title={copy.museumShare.scope}
        onClick={() => void share()}
      >
        <span className="site-nav-marker" aria-hidden="true">
          ↗
        </span>
        <span>{busy ? copy.museumShare.busy : copy.museumShare.button}</span>
      </button>
      {message ? (
        <div className="site-share-feedback" role="status">
          <span>{message}</span>
          {url ? (
            <>
              <input
                aria-label={copy.museumShare.link}
                readOnly
                value={url}
                onFocus={(event) => event.currentTarget.select()}
              />
              <small>{copy.museumShare.scope}</small>
              {canManage && !visitToken ? (
                <button
                  type="button"
                  className="button-secondary"
                  disabled={busy}
                  onClick={() => void revoke()}
                >
                  {copy.museumShare.close}
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
