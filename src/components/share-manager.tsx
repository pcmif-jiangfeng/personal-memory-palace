"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { requestJson } from "@/client/http-client";
import { readParentMemoryVersion } from "@/client/memory-api";
import { copy } from "@/i18n/zh-CN";

export function ShareManager({
  memoryId,
  museumId,
  onSaved,
}: {
  memoryId: string;
  museumId: string;
  onSaved: (version: number) => void;
}) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function configure(enabled: boolean) {
    if (busy) return;
    setBusy(true);
    try {
      const { path, memoryVersion } = await requestJson(
        `/api/shares?museumId=${encodeURIComponent(museumId)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ memoryId, enabled, mode: "link" }),
        },
        (payload) => {
          if (!payload || typeof payload !== "object")
            throw new TypeError("Invalid share response");
          const memoryVersion = readParentMemoryVersion(payload);
          if (!enabled && "ok" in payload && payload.ok === true)
            return { path: "", memoryVersion };
          if (
            enabled &&
            "url" in payload &&
            typeof payload.url === "string" &&
            /^\/share\/[A-Za-z0-9_-]+$/.test(payload.url)
          )
            return { path: payload.url, memoryVersion };
          throw new TypeError("Invalid share response");
        },
      );
      onSaved(memoryVersion);
      router.refresh();
      if (!enabled) {
        setUrl("");
        setMessage("分享已关闭，旧链接立即失效。");
        return;
      }
      const nextUrl = new URL(path, window.location.origin).href;
      setUrl(nextUrl);
      try {
        await navigator.clipboard.writeText(nextUrl);
        setMessage("分享链接已复制，访客只能查看这段记忆。");
      } catch {
        setMessage("分享已创建，请手动复制下面的链接。");
      }
    } catch {
      setMessage("分享设置未完成，请稍后重试。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="share-manager">
      <h3>分享这段记忆</h3>
      <p>持有链接的访客可以只读查看这段记忆，无需登录，不能查看其他私人内容。</p>
      <p className="field-help">{copy.management.shareEditWarning}</p>
      <button
        className="button-secondary"
        type="button"
        disabled={busy}
        onClick={() => void configure(true)}
      >
        复制这段记忆的链接
      </button>
      <button
        className="button-secondary"
        type="button"
        disabled={busy}
        onClick={() => void configure(false)}
      >
        关闭这段记忆的分享
      </button>
      {url ? (
        <input
          className="share-url"
          aria-label="分享链接"
          readOnly
          value={url}
          onFocus={(event) => event.currentTarget.select()}
        />
      ) : null}
      {message ? (
        <p className="form-message" role="status">
          {message}
        </p>
      ) : null}
    </div>
  );
}
