import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useContext,
  type CSSProperties,
} from "react";
import { usePortraitInsertion } from "../features/portrait-drag/usePortraitInsertion";
import { PortraitDragContext } from "../features/portrait-drag/PortraitDragContext";
import { useSelectionGrid } from "../features/workspace/useSelectionGrid";
import { TagContext } from "../features/tags/TagContext";
import type { Portrait, Section } from "../types/domain";
import { PortraitCard, type CardProps } from "./PortraitCard";
import {
  fixedPortraitLayout,
  galleryMetrics,
  type GalleryDisplay,
} from "../state/gridLayout";
import { hasUnavailableFolder } from "../state/folderStatus";
import { sectionStyle } from "../features/customise/appearance";
import { ColumnMenu } from "./ColumnMenu";
import { ColumnColourPicker } from "../features/customise/ColumnColourPicker";
import { PhotosPerRowControl } from "../features/portrait-size/PhotosPerRowControl";
interface Props extends Omit<CardProps, "portrait" | "selected"> {
  section: Section;
  portraits: Portrait[];
  totalCount: number;
  hidden: boolean;
  selectedId: string | null;
  onAdd: () => void;
  onImportImages: () => void;
  onSectionMenu: () => void;
  query: string;
  size: number;
  baseWidth: number;
  canvas: boolean;
  canvasTop: number;
  canvasLeft: number;
  canvasWidth: number;
  canvasHeight: number;
  canvasScale: number;
  canvasSectionLeft: number;
  resetViewToken: number;
  viewMode: "overview" | "focus";
  onFocus: () => void;
  colourOpen: boolean;
  onColourOpen: () => void;
  onColourClose: () => void;
  onColourChange: (colour: string) => void;
  photoColumns: number | null;
  onPhotoColumnsChange: (value: number | null) => void;
  display?: GalleryDisplay;
  fillWidth?: boolean;
}
export function SectionColumn({
  section: s,
  portraits,
  totalCount,
  hidden,
  selectedId,
  onAdd,
  onImportImages,
  onSectionMenu,
  query,
  size,
  baseWidth,
  canvas,
  canvasTop,
  canvasLeft,
  canvasWidth,
  canvasHeight,
  canvasScale,
  canvasSectionLeft,
  resetViewToken,
  viewMode,
  onFocus,
  colourOpen,
  onColourOpen,
  onColourClose,
  onColourChange,
  photoColumns,
  onPhotoColumnsChange,
  display = "cards",
  fillWidth = false,
  ...cardProps
}: Props) {
  const metrics = galleryMetrics(display);
  const wall = display === "wall";
  const tags = useContext(TagContext);
  const drag = useContext(PortraitDragContext);
  const scroll = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({
    width: 480,
    height: 600,
    top: 0,
    left: 0,
  });
  const [sectionOffset, setSectionOffset] = useState({ left: 0, top: 0 });
  // Measure after the new Focus/All layout has committed. Reading the old hidden
  // section during render can incorrectly cull every column of portraits.
  useLayoutEffect(() => {
    const element = scroll.current;
    const gallery = element?.closest<HTMLElement>(".catalogue");
    if (
      !canvas ||
      hidden ||
      !element ||
      !gallery ||
      !element.clientWidth ||
      !gallery.clientWidth
    )
      return;
    const rect = element.getBoundingClientRect();
    const viewportRect = gallery.getBoundingClientRect();
    const offset = {
      left:
        (rect.left -
          viewportRect.left +
          gallery.scrollLeft -
          Number(gallery.dataset.panOriginX || 0)) /
        canvasScale,
      top:
        (rect.top -
          viewportRect.top +
          gallery.scrollTop -
          Number(gallery.dataset.panOriginY || 0)) /
        canvasScale,
    };
    setSectionOffset((previous) =>
      Math.abs(previous.left - offset.left) < 0.1 &&
      Math.abs(previous.top - offset.top) < 0.1
        ? previous
        : offset,
    );
  }, [
    canvas,
    canvasLeft,
    canvasTop,
    canvasScale,
    hidden,
    viewMode,
    baseWidth,
    viewport.width,
    photoColumns,
    query,
    s.name,
    canvasSectionLeft,
    display,
    fillWidth,
  ]);
  const positions = useRef({
    overview: { top: 0, left: 0 },
    focus: { top: 0, left: 0 },
  });
  const previousQuery = useRef(query);
  const previousCanvas = useRef(canvas);
  const restore = useRef<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    positions.current = {
      overview: { top: 0, left: 0 },
      focus: { top: 0, left: 0 },
    };
    restore.current = null;
    const element = scroll.current;
    if (element) {
      element.scrollTop = 0;
      element.scrollLeft = 0;
    }
    setViewport((value) =>
      value.top === 0 && value.left === 0
        ? value
        : { ...value, top: 0, left: 0 },
    );
  }, [resetViewToken]);
  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth)
        setViewport((v) => ({
          ...v,
          width: el.clientWidth,
          height: el.clientHeight,
        }));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    const leavingCanvas = previousCanvas.current && !canvas;
    previousCanvas.current = canvas;
    if (previousQuery.current !== query) {
      positions.current = {
        overview: { top: 0, left: 0 },
        focus: { top: 0, left: 0 },
      };
      previousQuery.current = query;
    }
    if (hidden || !scroll.current) return;
    if (canvas) {
      restore.current = null;
      return;
    }
    const el = scroll.current;
    if (leavingCanvas) positions.current[viewMode].top = canvasTop;
    restore.current = positions.current[viewMode];
    setViewport({
      width: el.clientWidth,
      height: el.clientHeight,
      top: restore.current.top,
      left: restore.current.left,
    });
  }, [viewMode, hidden, query, canvas]);
  const g = fixedPortraitLayout(
    baseWidth,
    size,
    portraits.length,
    canvas ? Math.max(0, canvasTop - sectionOffset.top) : viewport.top,
    canvas ? canvasHeight : viewport.height,
    // The wall shows names over the photo and leaves tag chips off the card.
    wall
      ? 0
      : (tags && portraits.some((p) => p.tagIds?.length)
          ? { hide: 0, first: 18, three: 52, all: 52 }[tags.visibility]
          : 0) +
          (portraits.some(hasUnavailableFolder)
            ? metrics.unavailableHeight
            : 0),
    photoColumns,
    display,
    fillWidth,
  );
  const insertion = usePortraitInsertion({
    people: portraits,
    enabled: !!cardProps.reorderEnabled,
    columns: g.columns,
    width: g.cardWidth,
    rowHeight: g.rowHeight,
    cardHeight: g.cardHeight,
    gap: g.gap,
    sectionId: s.id,
    onMove: cardProps.onMove,
    onMoveMany: cardProps.onMoveMany,
  });
  useSelectionGrid(
    insertion.ref,
    portraits,
    {
      columns: g.columns,
      width: g.cardWidth,
      rowHeight: g.rowHeight,
      gap: g.gap,
      cardHeight: g.cardHeight,
    },
    hidden,
  );
  const visibleLeft = canvas ? canvasLeft - sectionOffset.left : viewport.left;
  const visibleWidth = canvas ? canvasWidth : viewport.width;
  const stride = g.cardWidth + g.gap;
  const columnStart = Math.max(
    0,
    Math.min(g.columns, Math.floor(visibleLeft / stride) - 1),
  );
  const columnEnd = Math.max(
    0,
    Math.min(g.columns, Math.ceil((visibleLeft + visibleWidth) / stride) + 1),
  );
  useLayoutEffect(() => {
    const el = scroll.current;
    // Restore only after virtualization has adopted the new panel width; the
    // old focused grid can be too short to hold an overview scroll position.
    if (
      !el ||
      canvas ||
      hidden ||
      restore.current === null ||
      el.clientWidth !== viewport.width
    )
      return;
    el.scrollTop = restore.current.top;
    el.scrollLeft = restore.current.left;
    restore.current = null;
    positions.current[viewMode] = { top: el.scrollTop, left: el.scrollLeft };
    setViewport((v) =>
      v.top === el.scrollTop && v.left === el.scrollLeft
        ? v
        : { ...v, top: el.scrollTop, left: el.scrollLeft },
    );
  }, [
    g.totalHeight,
    viewport.width,
    viewport.top,
    hidden,
    viewMode,
    query,
    canvas,
  ]);
  return (
    <section
      aria-label={s.name}
      data-section-id={s.id}
      className="section"
      // Two 12px name lines fit the fixed 32px label row only near 100% zoom.
      data-name-lines={canvasScale >= 0.95 ? 2 : 1}
      hidden={hidden}
      style={sectionStyle(s.color, true) as CSSProperties}
      onContextMenu={(event) => {
        if ((event.target as HTMLElement).closest(".portrait")) return;
        event.preventDefault();
        event.stopPropagation();
        cardProps.profile?.cancel();
        onSectionMenu();
      }}
      onDragOver={(e) => {
        if (
          cardProps.reorderEnabled &&
          e.dataTransfer.types.includes("application/x-organisation-portrait")
        )
          e.preventDefault();
      }}
      onDrop={(e) => {
        if (!cardProps.reorderEnabled) return;
        const id = e.dataTransfer.getData(
          "application/x-organisation-portrait",
        );
        if (id) {
          e.preventDefault();
          if (drag?.source?.id === id && drag.source.ids.length > 1)
            cardProps.onMoveMany?.(drag.source.ids, s.id, null);
          else cardProps.onMove?.(id, s.id, null);
          drag?.end();
        }
      }}
    >
      <div className="section-heading">
        <ColumnColourPicker
          name={s.name}
          value={s.color}
          open={colourOpen && !hidden}
          onOpen={onColourOpen}
          onClose={onColourClose}
          onChange={onColourChange}
        />
        <div className="section-heading-copy">
          <h2 title={s.name}>
            <button
              type="button"
              className="section-focus-button"
              aria-label={`Show ${s.name} category`}
              onClick={onFocus}
            >
              {s.name}
            </button>
          </h2>
          <small>
            {query.trim()
              ? `${portraits.length} / ${totalCount} matches`
              : `${totalCount} ${totalCount === 1 ? "portrait" : "portraits"}`}
          </small>
        </div>
        <ColumnMenu name={s.name}>
          <PhotosPerRowControl
            key={viewMode}
            name={s.name}
            value={photoColumns}
            resolved={g.columns}
            onChange={onPhotoColumnsChange}
          />
          <button
            onClick={(event) => {
              event.currentTarget
                .closest<HTMLElement>("[popover]")
                ?.hidePopover();
              onSectionMenu();
            }}
          >
            More section actions…
          </button>
        </ColumnMenu>
      </div>
      <div
        className="section-scroll"
        ref={scroll}
        tabIndex={canvas ? undefined : 0}
        aria-label={canvas ? `${s.name} portrait area` : `Scroll ${s.name}`}
        onScroll={(e) => {
          const top = e.currentTarget.scrollTop;
          const left = e.currentTarget.scrollLeft;
          if (hidden || canvas || restore.current !== null) return;
          positions.current[viewMode] = {
            top,
            left,
          };
          setViewport((v) =>
            v.top === top && v.left === left ? v : { ...v, top, left },
          );
        }}
      >
        {portraits.length ? (
          <div
            className="virtual-grid"
            ref={insertion.ref}
            onDragOverCapture={insertion.onDragOverCapture}
            onDragLeaveCapture={insertion.onDragLeaveCapture}
            onDropCapture={insertion.onDropCapture}
            role="listbox"
            aria-multiselectable="true"
            aria-label={`${s.name} portraits`}
            data-row-height={g.rowHeight}
            data-card-width={g.cardWidth}
            data-columns={g.columns}
            style={{
              height: g.totalHeight,
              width: g.contentWidth - metrics.inset * 2,
            }}
          >
            {insertion.preview && (
              <div
                className="portrait-insertion-marker"
                style={insertion.markerStyle}
                aria-hidden="true"
              />
            )}
            {!hidden &&
              Array.from(
                { length: Math.max(0, g.end - g.start) },
                (_, i) => i + g.start,
              ).map((row) => (
                <div
                  className="virtual-row"
                  key={row}
                  data-row={row}
                  style={{
                    top: row * g.rowHeight,
                    gridTemplateColumns: `repeat(${g.columns},${g.cardWidth}px)`,
                    columnGap: g.gap,
                  }}
                >
                  {portraits
                    .slice(
                      row * g.columns + columnStart,
                      row * g.columns + columnEnd,
                    )
                    .map((p, index) => (
                      <PortraitCard
                        key={p.id}
                        portrait={p}
                        selected={selectedId === p.id}
                        gridColumn={columnStart + index + 1}
                        insertionAnimated={insertion.animated}
                        folderCue={!wall}
                        insertionShift={insertion.shift(
                          row * g.columns + columnStart + index,
                        )}
                        {...cardProps}
                      />
                    ))}
                </div>
              ))}
          </div>
        ) : (
          <div className="empty">
            <h3>{query ? "No portraits found" : "Room for a collection"}</h3>
            <p>
              {query
                ? "Try another name or a word from your notes."
                : "Keep a portrait. Give its folder a familiar face."}
            </p>
            {!query && (
              <div className="button-row">
                <button onClick={onAdd}>+ Add portrait</button>
                <button onClick={onImportImages}>Import images…</button>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
