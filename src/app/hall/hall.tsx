"use client";

import { useEffect, useRef, useState } from "react";
import { recallMemory } from "@/client/memory-api";
import { collectionUrl, exhibitionUrl } from "@/domain/gallery-links";
import { exhibits, type Exhibit } from "./floor";
import { walk } from "./walk";

type Memory = { id: string; title: string; story: string; photo?: string | null };
type HallProps = {
  museumId: string;
  name: string;
  memories: Memory[];
  stages: { id: string; title: string }[];
};
type Panel = "guide" | Exhibit;

function Clock({ museumId, memories }: Pick<HallProps, "museumId" | "memories">) {
  const [result, setResult] = useState<Memory | null | "error">();
  useEffect(() => {
    let active = true;
    recallMemory(museumId)
      .then((memory) => {
        if (active) setResult(memory);
      })
      .catch(() => {
        if (active) setResult("error");
      });
    return () => {
      active = false;
    };
  }, [museumId]);
  if (result === undefined) return <p role="status">正在翻找回忆…</p>;
  if (result === "error") return <p role="alert">暂时没能取出记忆，请稍后再试。</p>;
  if (!result) return <p>齿轮还在等第一段记忆。去左边的书桌，挑一张照片吧。</p>;
  return (
    <Reading
      museumId={museumId}
      memory={{ ...result, photo: memories.find((m) => m.id === result.id)?.photo }}
    />
  );
}

function Reading({ memory, museumId }: { memory: Memory; museumId: string }) {
  return (
    <>
      {memory.photo && <img className="hall-photo" alt={memory.title} src={memory.photo} />}
      <h3>{memory.title}</h3>
      <p>{memory.story.length > 160 ? memory.story.slice(0, 160) + "…" : memory.story}</p>
      <a className="hall-action" href={exhibitionUrl(museumId, memory.id)}>
        阅读完整记忆 →
      </a>
    </>
  );
}

function Contents({ item, museumId, memories, stages }: { item: Exhibit } & HallProps) {
  const query = "?museumId=" + encodeURIComponent(museumId);
  const workspace = (
    <a className="hall-action" href={"/workspace" + query}>
      去整理台选照片 →
    </a>
  );
  switch (item.kind) {
    case "clock":
      return <Clock museumId={museumId} memories={memories} />;
    case "desk":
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
            onClick={(e) => {
              document.querySelector<HTMLButtonElement>(".background-music-toggle")?.click();
              e.currentTarget.closest("dialog")?.close();
            }}
          >
            播放 / 暂停音乐
          </button>
        </>
      );
    case "chapters":
      return (
        <>
          {stages.length ? (
            stages.map((stage) => (
              <a
                className="hall-row"
                key={stage.id}
                href={"/stages/" + encodeURIComponent(stage.id) + query}
              >
                {stage.title} ↗
              </a>
            ))
          ) : (
            <p>这里还没有章节。为一段时光起个名字吧。</p>
          )}
          <a className="hall-action" href={"/stages" + query}>
            管理人生章节 →
          </a>
        </>
      );
    case "collection":
      return (
        <>
          {memories.length ? (
            memories.map((m) => (
              <a className="hall-row" key={m.id} href={exhibitionUrl(museumId, m.id)}>
                {m.title} ↗
              </a>
            ))
          ) : (
            <p>这里会陈列你写下的记忆。</p>
          )}
          {memories.length ? (
            <a className="hall-action" href={collectionUrl(museumId, 1)}>
              浏览全部馆藏 →
            </a>
          ) : (
            workspace
          )}
        </>
      );
    case "frame": {
      const memory = memories[item.frame];
      return memory ? (
        <Reading museumId={museumId} memory={memory} />
      ) : (
        <>
          <p>这幅小画替你留了一个位置。写下新的记忆，它就会出现在展墙上。</p>
          {workspace}
        </>
      );
    }
  }
}

export function Hall(props: HallProps) {
  const { museumId, name, memories } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<Exhibit | null>(null);
  const game = useRef<ReturnType<typeof walk> | null>(null);
  const [near, setNear] = useState<Exhibit>();
  const [panel, setPanel] = useState<Panel | null>(null);
  useEffect(() => {
    const engine = walk(
      canvas.current!,
      memories.map((m) => m.photo ?? null),
      setNear,
      setPanel,
    );
    game.current = engine;
    return () => {
      engine.destroy();
      game.current = null;
    };
  }, [memories]);
  useEffect(() => {
    game.current?.pause(Boolean(panel));
    if (panel) dialog.current?.showModal();
  }, [panel]);
  return (
    <section className="hall" aria-label="中央大厅">
      <canvas
        ref={canvas}
        aria-label="中央大厅。用方向键或 WASD 行走，靠近展品按 E 互动。也可以在导览中选择目的地。"
      />
      <header className="hall-header">
        <div className="hall-title">
          <span aria-hidden="true">✦</span>
          <div>
            <h1>中央大厅</h1>
            <small>{name}</small>
          </div>
        </div>
        <a href={"/?museumId=" + encodeURIComponent(museumId)}>← 网页模式</a>
      </header>
      <div className="hall-controls">
        <button type="button" onClick={() => setPanel("guide")}>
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
        onClose={() => {
          setPanel(null);
          if (pending.current) {
            game.current?.pause(false);
            game.current?.visit(pending.current);
            pending.current = null;
          }
        }}
      >
        <div className="hall-dialog-title">
          <h2 id="hall-panel-title">{panel === "guide" ? "大厅导览" : panel?.label}</h2>
          <button aria-label="关闭" type="button" onClick={() => dialog.current?.close()}>
            ×
          </button>
        </div>
        {panel === "guide" ? (
          <>
            <p>
              点击地面或拖动行走，也可以用方向键或 WASD 移动。靠近金色光点后按
              E，或直接选择下方目的地。
            </p>
            {exhibits.map((item) => (
              <button
                className="hall-row"
                type="button"
                key={item.label}
                onClick={() => {
                  pending.current = item;
                  dialog.current?.close();
                }}
              >
                {item.label}
                {item.kind === "frame" && memories[item.frame]
                  ? " · " + memories[item.frame].title
                  : ""}{" "}
                →
              </button>
            ))}
          </>
        ) : (
          panel && <Contents item={panel} {...props} />
        )}
      </dialog>
    </section>
  );
}
