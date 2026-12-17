import Link from "next/link";
import { useState, type ReactNode } from "react";
import { tourLinks, hallUrl, type TourScope } from "@/domain/gallery-links";
import { gallery, unfiledId } from "./floor";

export type Stage = { id: string; title: string };
export type Chapter = Stage & {
  description: string;
  room: number;
  rooms: number;
  entries: { title: string; date: string | null }[];
};

export function visitKey(visitorKey: string, museumId: string | undefined, id?: string) {
  return "hall:" + JSON.stringify([visitorKey, museumId, id]);
}

function lastRoom(key: string) {
  try {
    const value = Number(sessionStorage.getItem(key + ":room"));
    return Number.isSafeInteger(value) && value > 0 ? value : 1;
  } catch {
    return 1;
  }
}

function Pages<T extends { title: string }>({
  items,
  label,
  initial = 1,
  size = 4,
  row,
}: {
  items: T[];
  label: string;
  initial?: number;
  size?: number;
  row: (item: T, index: number) => ReactNode;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(initial);
  const term = search.trim().toLowerCase();
  const matches = items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.title.toLowerCase().includes(term));
  const count = Math.ceil(matches.length / size);
  return (
    <div className="hall-pages">
      <div className="hall-search">
        <input
          type="search"
          placeholder={label}
          aria-label={label}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <small role="status">共 {matches.length} 项</small>
      </div>
      {matches.length ? (
        matches.slice((page - 1) * size, page * size).map(({ item, index }) => row(item, index))
      ) : (
        <p>没有找到匹配的内容，试试别的关键词。</p>
      )}
      {count > 1 && (
        <nav className="hall-pager" aria-label="翻页">
          <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>
            ← 上一页
          </button>
          <select
            aria-label="跳转页码"
            value={page}
            onChange={(e) => setPage(Number(e.target.value))}
          >
            {Array.from({ length: count }, (_, i) => (
              <option key={i} value={i + 1}>
                {i + 1} / {count}
              </option>
            ))}
          </select>
          <button type="button" disabled={page === count} onClick={() => setPage(page + 1)}>
            下一页 →
          </button>
        </nav>
      )}
    </div>
  );
}

export function Chapters({
  visitorKey,
  scope,
  stages,
  chapter,
}: {
  visitorKey: string;
  scope: TourScope;
  stages: Stage[];
  chapter?: Chapter;
}) {
  return (
    <>
      {stages.length ? (
        <Pages
          items={stages}
          label="搜索章节"
          row={(stage, index) => {
            const active = chapter?.id === stage.id;
            const room = active
              ? chapter.room
              : lastRoom(visitKey(visitorKey, scope.museumId, stage.id));
            const content = (
              <>
                <span>{String(index + 1).padStart(2, "0")}</span>
                <strong>{active ? stage.title : "走进「" + stage.title + "」"}</strong>
                <small>{active ? "正在参观" : room > 1 ? "续逛第 " + room + " 室 →" : "→"}</small>
              </>
            );
            return active ? (
              <div className="hall-row" key={stage.id} aria-current="page">
                {content}
              </div>
            ) : (
              <Link
                prefetch={false}
                className="hall-row"
                key={stage.id}
                href={hallUrl(scope, stage.id, room)}
              >
                {content}
              </Link>
            );
          }}
        />
      ) : (
        <p>{scope.token ? "还没有展出的章节。" : "这里还没有章节。为一段时光起个名字吧。"}</p>
      )}
      {scope.token === undefined && (
        <Link
          prefetch={false}
          className="hall-action"
          href={"/stages?museumId=" + encodeURIComponent(scope.museumId)}
        >
          管理人生章节 →
        </Link>
      )}
    </>
  );
}

export function Album({
  chapter,
  scope,
  onSelect,
}: {
  chapter: Chapter;
  scope: TourScope;
  onSelect: (index: number) => void;
}) {
  const { title, description, entries, room } = chapter;
  return (
    <>
      <h3>{title}</h3>
      {description && <p>{description}</p>}
      {entries.length ? (
        <Pages
          items={entries}
          label="搜索本章记忆"
          initial={room}
          size={gallery.prints.length}
          row={(entry, index) => {
            const number = Math.floor(index / gallery.prints.length) + 1;
            return (
              <button
                key={index}
                type="button"
                className="hall-row"
                onClick={() => onSelect(index)}
              >
                <span>{String(index + 1).padStart(2, "0")}</span>
                <strong>
                  {entry.title}
                  {!scope.token && <small>{entry.date ?? "日期未记"}</small>}
                </strong>
                <small>{number === room ? "本室" : "第 " + number + " 室"} →</small>
              </button>
            );
          }}
        />
      ) : (
        <p>{scope.token ? "这一章还没有展出的记忆。" : "展厅已经准备好了，等你放进第一段记忆。"}</p>
      )}
      {chapter.id === unfiledId ? (
        <Link prefetch={false} className="hall-action" href={tourLinks(scope).collection}>
          浏览全部馆藏 →
        </Link>
      ) : (
        <Link prefetch={false} className="hall-action" href={tourLinks(scope).stage(chapter.id)}>
          查看完整章节 →
        </Link>
      )}
    </>
  );
}
