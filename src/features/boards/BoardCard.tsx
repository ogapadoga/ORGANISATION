import { useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { Board } from "../../services/boards";
import type { FolderStatus } from "../../types/domain";
import { boardFolders } from "../../services/folders";
import { useVisibleFolderStatus } from "../../state/useVisibleFolderStatus";
import { Icon } from "../../components/Icon";
import { titleLines } from "./boardLayout";
import { EditableName } from "../name-editing/EditableName";
import blush from "../../assets/boards/blush.svg";
import blue from "../../assets/boards/blue.svg";
import cream from "../../assets/boards/cream.svg";
const covers = [blush, blue, cream];
export function BoardCard({
  item: p,
  selected,
  reorder,
  onSelect,
  onOpen,
  onMenu,
  onMove,
  onStatus,
}: {
  item: Board;
  selected: boolean;
  reorder: boolean;
  onSelect: (id: string) => void;
  onOpen: (p: Board) => void;
  onMenu: (p: Board) => void;
  onMove: (id: string, before: string) => void;
  onStatus: (id: string, path: string, status: FolderStatus) => void;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  useVisibleFolderStatus(p, onStatus, boardFolders);
  const missing =
    !!p.linkedFolderPath &&
    !!p.lastFolderStatus &&
    !["available", "unknown"].includes(p.lastFolderStatus);
  const fallback = !p.thumbnailPath || broken === p.thumbnailPath;
  const palette = [...p.id].reduce((n, c) => n + c.charCodeAt(0), 0) % 3;
  return (
    <article
      className={`board-card thumbnail-image ${missing ? "board-unavailable" : ""}`}
      data-photo-id={p.id}
      data-photo-kind="board"
      data-photo-name={p.displayName}
      data-folder-id={p.id}
      data-folder-kind="board"
      data-folder-name={p.displayName}
      data-folder-path={p.linkedFolderPath ?? ""}
      data-folder-linked={p.linkedFolderPath ? "true" : undefined}
      role="option"
      aria-label={p.displayName}
      aria-selected={selected}
      tabIndex={0}
      onClick={() => onSelect(p.id)}
      onDoubleClick={() => onOpen(p)}
      onContextMenu={(e) => {
        e.preventDefault();
        onSelect(p.id);
        onMenu(p);
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter") {
          e.preventDefault();
          onOpen(p);
        }
        if (e.key === " ") {
          e.preventDefault();
          onSelect(p.id);
        }
        if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
          e.preventDefault();
          onMenu(p);
        }
      }}
      draggable={reorder}
      onDragStart={(e) => {
        e.dataTransfer.setData("application/x-organisation-board", p.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(e) => {
        if (
          reorder &&
          e.dataTransfer.types.includes("application/x-organisation-board")
        ) {
          e.preventDefault();
          e.currentTarget.classList.add("drop-target");
        }
      }}
      onDragLeave={(e) => e.currentTarget.classList.remove("drop-target")}
      onDrop={(e) => {
        e.currentTarget.classList.remove("drop-target");
        if (!reorder) return;
        const id = e.dataTransfer.getData("application/x-organisation-board");
        if (id) {
          e.preventDefault();
          onMove(id, p.id);
        }
      }}
    >
      <img
        className="board-cover"
        src={fallback ? covers[palette] : convertFileSrc(p.thumbnailPath!)}
        alt=""
        loading="lazy"
        draggable={false}
        onError={() => setBroken(p.thumbnailPath)}
      />
      <div
        className="board-wash"
        style={fallback ? undefined : { background: "rgba(255,250,248,.48)" }}
      />
      <h2
        className="board-title"
        title={p.displayTitle}
        style={
          p.displayTitle.length > 55
            ? { fontSize: "clamp(16px, 4.4cqw, 27px)" }
            : undefined
        }
      >
        <EditableName
          target={{ id: p.id, kind: "board", name: p.displayTitle }}
        >
          {titleLines(p.displayTitle)}
        </EditableName>
      </h2>
      <button
        className="board-menu"
        title="Item actions"
        aria-label={`Actions for ${p.displayName}`}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onMenu(p);
        }}
      >
        <Icon name="more" />
      </button>
      <button
        className="board-folder"
        title={
          missing
            ? "Folder unavailable — relink"
            : p.linkedFolderPath
              ? "Open folder"
              : "Link folder"
        }
        aria-label={`${missing ? "Relink folder" : p.linkedFolderPath ? "Open folder" : "Link folder"} for ${p.displayName}`}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onOpen(p);
        }}
      >
        <svg
          viewBox="0 0 24 24"
          width="15"
          height="15"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <path d="M3 7V5h6l2 2h10v13H3Z" />
          {!p.linkedFolderPath && <path d="M9 13h6m-3-3v6" />}
        </svg>
        {missing && <span>!</span>}
      </button>
    </article>
  );
}
