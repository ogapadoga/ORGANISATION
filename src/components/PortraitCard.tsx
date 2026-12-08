import { useVisibleFolderStatus } from "../state/useVisibleFolderStatus";
import { hasUnavailableFolder } from "../state/folderStatus";
import { PORTRAIT_RATIO } from "../features/thumbnail/geometry";
import { useState, useContext, type ReactNode } from "react";
import { CardTags } from "../features/tags/TagContext";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { Portrait, FolderStatus } from "../types/domain";
import { EditableName } from "../features/name-editing/EditableName";
import type { ProfileActivation } from "../features/profile/useProfileActivation";
import type { MenuPosition } from "./ActionsMenu";
import {
  PortraitDragContext,
  PORTRAIT_DRAG_TYPE,
} from "../features/portrait-drag/PortraitDragContext";
import { SelectionContext } from "../features/workspace/useSelection";
import { useHasFolderLink } from "../features/power/PowerContext";
import { FolderLinkCue, unlinkedFolderBorder } from "./FolderLinkCue";
import { dragOut, useAltKey } from "../features/portrait-drag/dragOut";
export interface CardProps {
  onStatus?: (id: string, path: string, status: FolderStatus) => void;
  onMove?: (id: string, sectionId: string, beforeId: string | null) => void;
  onMoveMany?: (
    ids: string[],
    sectionId: string,
    beforeId: string | null,
  ) => void;
  reorderEnabled?: boolean;
  portrait: Portrait;
  selected: boolean;
  onSelect: (id: string) => void;
  onMenu: (p: Portrait, position?: MenuPosition) => void;
  onOpen: (p: Portrait) => void;
  showFolder: boolean;
  caption?: ReactNode;
  photoRatio?: number;
  gridColumn?: number;
  insertionShift?: number;
  insertionAnimated?: boolean;
  profile?: ProfileActivation;
  /** The Gallery Wall leaves the no-folder frame off; the folder button remains. */
  folderCue?: boolean;
}
export function PortraitCard({
  onStatus,
  onMove,
  onMoveMany,
  reorderEnabled,
  portrait: p,
  selected,
  onSelect,
  onMenu,
  onOpen,
  showFolder,
  caption,
  photoRatio,
  gridColumn,
  insertionShift = 0,
  insertionAnimated = false,
  profile,
  folderCue = true,
}: CardProps) {
  const selection = useContext(SelectionContext);
  const drag = useContext(PortraitDragContext);
  const alt = useAltKey();
  useVisibleFolderStatus(p, onStatus);
  const [broken, setBroken] = useState<string | null>(null);
  const initial = p.displayName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0])
    .join("");
  const missing = hasUnavailableFolder(p);
  const unlinked = !useHasFolderLink(p);
  const cue = unlinked && folderCue;
  return (
    <article
      className="portrait"
      style={{
        gridColumn,
        translate: insertionAnimated ? `${insertionShift}px 0` : undefined,
      }}
      data-insertion-animated={insertionAnimated || undefined}
      data-drag-source={drag?.source?.ids.includes(p.id) || undefined}
      data-portrait-id={p.id}
      draggable={
        (alt && !!p.thumbnailPath) ||
        (reorderEnabled && (!selection?.explicit || selection.ids.has(p.id)))
      }
      onDragStart={(e) => {
        // Alt+drag copies the photos out to Explorer or another app.
        if (e.altKey && p.thumbnailPath) {
          e.preventDefault();
          profile?.cancel();
          selection?.suppressClick();
          const ids = selection?.ids.has(p.id)
            ? selection.dragIds(p.id)
            : [p.id];
          void dragOut(ids.map((id) => ({ id })));
          return;
        }
        if (
          e.defaultPrevented ||
          !reorderEnabled ||
          (selection?.explicit && !selection.ids.has(p.id))
        ) {
          e.preventDefault();
          return;
        }
        profile?.cancel();
        // Dragging an unselected portrait moves only that portrait and drops
        // any leftover selection, so a group never travels unnoticed.
        if (selection?.ids.size && !selection.ids.has(p.id))
          selection.setIds(new Set());
        drag?.start(
          p.id,
          p.sectionId,
          selection?.enabled ? selection.dragIds(p.id) : [p.id],
        );
        selection?.suppressClick();
        e.dataTransfer.setData(PORTRAIT_DRAG_TYPE, p.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragEnd={() => {
        drag?.end();
        selection?.suppressClick();
      }}
      onDragOver={(e) => {
        if (
          reorderEnabled &&
          e.dataTransfer.types.includes("application/x-organisation-portrait")
        ) {
          e.preventDefault();
          e.stopPropagation();
          e.currentTarget.classList.add("drop-target");
        }
      }}
      onDragLeave={(e) => e.currentTarget.classList.remove("drop-target")}
      onDrop={(e) => {
        e.currentTarget.classList.remove("drop-target");
        if (!reorderEnabled) return;
        const id = e.dataTransfer.getData(
          "application/x-organisation-portrait",
        );
        if (id) {
          e.preventDefault();
          e.stopPropagation();
          if (drag?.source?.id === id && drag.source.ids.length > 1)
            onMoveMany?.(drag.source.ids, p.sectionId, p.id);
          else onMove?.(id, p.sectionId, p.id);
          drag?.end();
        }
      }}
      role="option"
      aria-label={p.displayName}
      aria-selected={selection?.enabled ? selection.ids.has(p.id) : selected}
      tabIndex={0}
      onClick={(e) => {
        if (selection?.ignoreClick()) return;
        // Only Ctrl/Shift or the Select portraits tool add to a selection.
        // A plain click clears leftovers, so later drags move one portrait.
        if (
          selection &&
          (selection.explicit || e.ctrlKey || e.metaKey || e.shiftKey)
        ) {
          profile?.cancel();
          e.currentTarget.focus({ preventScroll: true });
          selection.select(p.id, e);
          return;
        }
        if (selection?.ids.size) selection.setIds(new Set());
        onSelect(p.id);
        if (e.detail < 2 && !e.ctrlKey && !e.shiftKey)
          profile?.request(p.id, e.currentTarget);
      }}
      onDoubleClick={() => {
        profile?.cancel();
        if (selection?.enabled) return;
        onOpen(p);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        profile?.cancel();
        onSelect(p.id);
        onMenu(p, { x: e.clientX, y: e.clientY });
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter") {
          e.preventDefault();
          if (profile) profile.open(p.id);
          else onOpen(p);
        }
        if (e.key === " ") {
          e.preventDefault();
          if (selection?.enabled) selection.select(p.id, e);
          else onSelect(p.id);
        }
        if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
          e.preventDefault();
          profile?.cancel();
          const rect = e.currentTarget.getBoundingClientRect();
          onMenu(p, {
            x: rect.left + Math.min(24, rect.width / 2),
            y: rect.top + Math.min(24, rect.height / 2),
          });
        }
      }}
    >
      <div
        className={`portrait-photo ${p.thumbnailPath && broken !== p.thumbnailPath ? "thumbnail-image" : ""}`}
        data-photo-id={p.id}
        data-photo-kind="portrait"
        data-photo-name={p.displayName}
        data-folder-id={p.id}
        data-folder-kind="portrait"
        data-folder-name={p.displayName}
        data-folder-path={p.linkedFolderPath ?? ""}
        data-folder-linked={p.linkedFolderPath ? "true" : undefined}
        data-folder-unlinked={unlinked || undefined}
        title={unlinked ? "No linked folder" : undefined}
        style={{
          aspectRatio: photoRatio ?? PORTRAIT_RATIO,
          ...(cue ? unlinkedFolderBorder : {}),
        }}
      >
        {p.thumbnailPath && broken !== p.thumbnailPath ? (
          <img
            style={
              p.thumbnailPath.endsWith(".png")
                ? { objectFit: "contain" }
                : undefined
            }
            src={convertFileSrc(p.thumbnailPath)}
            alt=""
            loading="lazy"
            draggable={false}
            onError={() => setBroken(p.thumbnailPath)}
          />
        ) : (
          <span className="initials" aria-label="No thumbnail">
            {initial}
          </span>
        )}
        {cue && <FolderLinkCue />}
        {showFolder && (
          <button
            className={`folder-action ${missing ? "unavailable" : ""}`}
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
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            >
              <path d="M3 7V5h6l2 2h10v13H3Z" />
              {!p.linkedFolderPath && <path d="M9 13h6m-3-3v6" />}
            </svg>
            {missing && <span>!</span>}
          </button>
        )}
      </div>
      <div className="portrait-name" title={p.displayName}>
        <EditableName
          target={{ id: p.id, kind: "portrait", name: p.displayName }}
        >
          {p.displayName}
        </EditableName>
      </div>
      {missing && <span className="status-label">Folder unavailable</span>}
      <CardTags portrait={p} />
      {caption}
    </article>
  );
}
