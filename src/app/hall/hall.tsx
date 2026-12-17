"use client";

import Link from "next/link";
import { imageVariantUrl } from "@/components/image-variant-url";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { recallMemory, recallVisitMemory } from "@/client/memory-api";
import { tourLinks, hallUrl, type TourScope } from "@/domain/gallery-links";
import { atrium, gallery, roomFloor, unfiledId, type Point, type Exhibit } from "./floor";
import { warmGallery } from "./paint";
import { savePosition, walk } from "./walk";
import { Album, Chapters, visitKey, type Chapter, type Stage } from "./directory";

type Memory = { id: string; title: string; story: string; photo?: string | null };
type HallProps = {
  visitorKey: string;
  chapter?: Chapter;
  scope: TourScope;
  name: string;
  memories: Memory[];
  stages: Stage[];
};
type Panel = "guide" | "directory" | Exhibit;

function roomKey(key: string, room: number) {
  return room > 1 ? key + ":room:" + room : key;
}

function Clock({ scope, memories }: Pick<HallProps, "scope" | "memories">) {
  const [result, setResult] = useState<Memory | null | "error">();
  useEffect(() => {
    let active = true;
    (scope.token !== undefined ? recallVisitMemory(scope.token) : recallMemory(scope.museumId))
      .then((memory) => {
        if (active) setResult(memory);
      })
      .catch(() => {
        if (active) setResult("error");
      });
    return () => {
      active = false;
    };
  }, [scope]);
  if (result === undefined) return <p role="status">正在翻找回忆…</p>;
  if (result === "error") return <p role="alert">暂时没能取出记忆，请稍后再试。</p>;
  if (!result)
    return (
      <p>
        {scope.token ? "还没有展出的记忆。" : "齿轮还在等第一段记忆。去左边的书桌，挑一张照片吧。"}
      </p>
    );
  return (
    <Reading
      scope={scope}
      memory={{ ...result, photo: memories.find((m) => m.id === result.id)?.photo }}
    />
  );
}

function Reading({
  memory,
  scope,
  date,
}: {
  memory: Memory;
  scope: TourScope;
  date?: string | null;
}) {
  return (
    <>
      {memory.photo && (
        <img
          className="hall-photo"
          alt={memory.title}
          src={imageVariantUrl(memory.photo, "preview")}
        />
      )}
      <h3>{memory.title}</h3>
      {date && <time dateTime={date}>{date}</time>}
      <p>{memory.story.length > 160 ? memory.story.slice(0, 160) + "…" : memory.story}</p>
      <Link prefetch={false} className="hall-action" href={tourLinks(scope).memory(memory.id)}>
        阅读完整记忆 →
      </Link>
    </>
  );
}

function Contents({
  chapter,
  item,
  scope,
  memories,
  onSelect,
  onClose,
}: { item: Exhibit; onSelect: (index: number) => void; onClose: () => void } & HallProps) {
  const links = tourLinks(scope);
  const workspace =
    scope.token !== undefined ? null : (
      <Link
        prefetch={false}
        className="hall-action"
        href={"/workspace?museumId=" + encodeURIComponent(scope.museumId)}
      >
        去整理台选照片 →
      </Link>
    );
  switch (item.kind) {
    case "clock":
      return <Clock scope={scope} memories={memories} />;
    case "desk":
      if (scope.token)
        return (
          <>
            <p>翻开桌上的馆藏目录，寻找想读的记忆。</p>
            <Link prefetch={false} className="hall-action" href={links.collection}>
              浏览全部馆藏 →
            </Link>
          </>
        );
      return (
        <>
          <p>摊开的本子上，留着一张空白的纸。</p>
          <p>如果只能留下一张照片，你会选哪一张？</p>
          {workspace}
        </>
      );
    case "music":
      return (
        <>
          <p>一张唱片，一段旧时光。</p>
          <button
            type="button"
            className="hall-action"
            onClick={() => {
              document.querySelector<HTMLButtonElement>(".background-music-toggle")?.click();
              onClose();
            }}
          >
            播放 / 暂停音乐
          </button>
        </>
      );
    case "exit":
      return (
        <Link prefetch={false} className="hall-action" href={hallUrl(scope)}>
          回到中央大厅 →
        </Link>
      );
    case "album":
      return chapter && <Album chapter={chapter} scope={scope} onSelect={onSelect} />;
    case "collection":
      return (
        <>
          {memories.length ? (
            memories.map((m) => (
              <Link prefetch={false} className="hall-row" key={m.id} href={links.memory(m.id)}>
                {m.title} ↗
              </Link>
            ))
          ) : (
            <p>{scope.token ? "这里还没有展出的记忆。" : "这里会陈列你写下的记忆。"}</p>
          )}
          {memories.length ? (
            <Link prefetch={false} className="hall-action" href={links.collection}>
              浏览全部馆藏 →
            </Link>
          ) : (
            workspace
          )}
        </>
      );
    case "frame": {
      const memory = memories[item.frame];
      if (!memory && scope.token) return <p>这只相框还在等待下一件展品。</p>;
      const date = chapter?.entries[(chapter.room - 1) * gallery.prints.length + item.frame]?.date;
      return memory ? (
        <Reading scope={scope} memory={memory} date={date} />
      ) : (
        <>
          <p>
            {chapter?.id === unfiledId
              ? "还没有选定章节的记忆，会陈列在这里。"
              : chapter
                ? "这幅小画替你留了一个位置。把记忆放进这个章节，就能在这里看到它。"
                : "这幅小画替你留了一个位置。写下新的记忆，它就会出现在展墙上。"}
          </p>
          {workspace}
        </>
      );
    }
  }
}

export function Hall(props: HallProps) {
  const { visitorKey, scope, name, memories, chapter } = props;
  const key = visitKey(visitorKey, scope.museumId, chapter?.id);
  const room = chapter?.room ?? 1;
  const rooms = chapter?.rooms ?? 1;
  const floor = useMemo(() => (chapter ? roomFloor(room, rooms) : atrium), [chapter, room, rooms]);
  const router = useRouter();
  const [moving, startTransition] = useTransition();
  const enter = useCallback(
    (to: number, target: Point, direction: number) => {
      if (!chapter) return;
      savePosition(roomKey(key, to), {
        x: target.x,
        y: target.y,
        direction,
      });
      startTransition(() => router.push(hallUrl(scope, chapter.id, to)));
    },
    [chapter, key, scope, router],
  );
  const title = chapter?.title ?? "中央大厅";
  const canvas = useRef<HTMLCanvasElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [scene, setScene] = useState<"loading" | "ready" | "error">("loading");
  const game = useRef<ReturnType<typeof walk> | null>(null);
  const [near, setNear] = useState<Exhibit>();
  const [panel, setPanel] = useState<Panel | null>(null);
  // The native close event arrives on a later frame. Release input before the next keydown.
  function closePanel() {
    dialog.current?.close();
    game.current?.pause(moving);
    setPanel(null);
  }
  function visit(item: Exhibit) {
    if (moving) return;
    game.current?.jump(item);
  }
  function selectEntry(index: number) {
    const to = Math.floor(index / gallery.prints.length) + 1;
    const target = floor.exhibits.find(
      (item) => item.kind === "frame" && item.frame === index % gallery.prints.length,
    );
    if (!target) return;
    if (to === room) visit(target);
    else enter(to, target, 1);
  }
  useEffect(() => {
    function markRoom() {
      if (!chapter) return;
      try {
        sessionStorage.setItem(key + ":room", String(room));
      } catch {
        // The directory still opens at room one when storage is blocked.
      }
    }
    markRoom();
    const engine = walk(
      canvas.current!,
      floor,
      roomKey(key, room),
      memories.map((m) => (m.photo ? imageVariantUrl(m.photo) : null)),
      setNear,
      (item) => {
        if (item.kind === "door") {
          enter(room + item.delta, item.arrival, 0);
        } else setPanel(item.kind === "chapters" ? "directory" : item);
      },
      setScene,
    );
    game.current = engine;
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) {
        markRoom();
        dialog.current?.close();
      }
    };
    window.addEventListener("pageshow", resume);
    return () => {
      window.removeEventListener("pageshow", resume);
      engine.destroy();
      game.current = null;
    };
  }, [floor, memories, key, chapter, room, enter]);
  useEffect(() => {
    game.current?.pause(Boolean(panel) || moving);
    if (panel === "directory" && !chapter && props.stages.length) warmGallery();
    const modal = dialog.current;
    if (panel && modal) {
      if (!modal.open) modal.showModal();
      modal.scrollTop = 0;
      modal.querySelector("button")?.focus({ preventScroll: true });
    }
  }, [panel, moving, chapter, props.stages.length]);
  const guideTitle = chapter ? "展厅导览" : "大厅导览";
  const panelTitle =
    panel === "guide" ? guideTitle : panel === "directory" ? "章节导览册" : panel?.label;
  const roomLabel = chapter ? "第 " + room + " / " + rooms + " 展室" : name;
  return (
    <section className="hall" aria-label={title}>
      <canvas
        ref={canvas}
        aria-label={title + "。用方向键或 WASD 行走，靠近展品按 E 互动。也可以在导览中选择目的地。"}
      />
      {scene === "loading" && (
        <div className="hall-loading" role="status">
          正在点亮展厅…
        </div>
      )}
      {scene === "error" && (
        <div className="hall-loading" role="alert">
          展厅布景加载失败
          <button type="button" onClick={() => window.location.reload()}>
            重新加载
          </button>
        </div>
      )}
      <header className="hall-header">
        <div className="hall-title">
          <span aria-hidden="true">✦</span>
          <div>
            <h1 title={title}>{title}</h1>
            <small aria-live="polite" className={chapter ? "hall-room" : undefined}>
              {moving ? "正在进入展室…" : roomLabel}
            </small>
          </div>
        </div>
        {chapter ? (
          <Link prefetch={false} href={hallUrl(scope)}>
            ← 中央大厅
          </Link>
        ) : (
          <Link prefetch={false} href={tourLinks(scope).home}>
            ← 网页模式
          </Link>
        )}
      </header>
      <div className="hall-controls">
        <button type="button" disabled={moving} onClick={() => setPanel("guide")}>
          ☷　导览
        </button>
        <span className="hall-keys">
          <kbd>W A S D</kbd> 移动　 <kbd>E</kbd> 互动　 ·　点击展品可自动走近
        </span>
        <span className="hall-touch">拖动行走 · 点击展品</span>
        <div aria-live="polite">
          {near && (
            <button
              className="hall-interact"
              disabled={moving}
              type="button"
              onClick={() => game.current?.visit(near)}
            >
              <kbd>E</kbd>
              {near.label}
            </button>
          )}
        </div>
      </div>
      <dialog
        ref={dialog}
        className="hall-dialog"
        aria-labelledby="hall-panel-title"
        onCancel={(event) => {
          event.preventDefault();
          closePanel();
        }}
        onClose={(event) => {
          if (!event.currentTarget.open) setPanel(null);
        }}
      >
        <div className="hall-dialog-title">
          <h2 id="hall-panel-title">{panelTitle}</h2>
          <button aria-label="关闭" type="button" onClick={closePanel}>
            ×
          </button>
        </div>
        {panel === "guide" ? (
          <>
            <p>
              选择下方目的地即可直达。想慢慢逛，可以点击展品让小人走过去，也可以拖动或用方向键、WASD
              自由行走。
            </p>
            {chapter && (
              <button type="button" className="hall-row" onClick={() => setPanel("directory")}>
                章节导览册 · 切换章节 →
              </button>
            )}
            {floor.exhibits
              .filter((item) => !chapter || item.kind !== "chapters")
              .map((item) => (
                <button
                  className="hall-row"
                  type="button"
                  key={item.label}
                  onClick={() => visit(item)}
                >
                  {item.label}
                  {item.kind === "frame" && memories[item.frame]
                    ? " · " + memories[item.frame].title
                    : ""}{" "}
                  →
                </button>
              ))}
          </>
        ) : panel === "directory" ? (
          <Chapters {...props} />
        ) : (
          panel && <Contents item={panel} {...props} onSelect={selectEntry} onClose={closePanel} />
        )}
      </dialog>
    </section>
  );
}
