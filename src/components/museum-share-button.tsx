"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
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
  const pathname = usePathname();
  const router = useRouter();
  const [feedback, setFeedback] = useState<{ message: string; url?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!feedback) return;
    function dismiss() {
      setFeedback(null);
    }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") dismiss();
    }
    function outside(event: PointerEvent) {
      if (event.target instanceof Element && !event.target.closest(".site-share-feedback"))
        dismiss();
    }
    const timer = feedback.url ? undefined : window.setTimeout(dismiss, 3000);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [feedback]);
  if (!visitToken && !museumId) return null;

  async function share() {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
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
      if (pathname === "/account") router.refresh();
      try {
        await navigator.clipboard.writeText(nextUrl);
        setFeedback({ message: copy.museumShare.copied });
      } catch {
        setFeedback({ message: copy.museumShare.manual, url: nextUrl });
      }
    } catch {
      setFeedback({ message: copy.museumShare.failed });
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
      {feedback ? (
        <div className="site-share-feedback" role="status">
          <span>{feedback.message}</span>
          {feedback.url ? (
            <>
              <input
                aria-label={copy.museumShare.link}
                readOnly
                value={feedback.url}
                onFocus={(event) => event.currentTarget.select()}
              />
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  setFeedback(null);
                }}
              >
                收起
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export function MuseumShareSettings({ museumId, enabled }: { museumId: string; enabled: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function revoke() {
    if (busy || !window.confirm("关闭本馆分享后，已发出的参观链接会立即失效。确定关闭吗？")) return;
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
      router.refresh();
      setMessage("");
    } catch {
      setMessage(copy.museumShare.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="login-form" aria-label="本馆分享">
      <h2>本馆分享</h2>
      <p role="status">
        {enabled ? "已开启。持链接的访客可以免登录参观本馆。" : copy.museumShare.revoked}
      </p>
      {enabled && (
        <>
          <p>{copy.museumShare.scope}</p>
          <button className="button-secondary" type="button" disabled={busy} onClick={revoke}>
            {busy ? copy.museumShare.busy : copy.museumShare.close}
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
