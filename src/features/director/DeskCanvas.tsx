import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { Portrait } from "../../types/domain";
import {
  fit,
  lineEnds,
  moveNodes,
  zoomAt,
  type Board,
  type DeskNode,
  type Camera,
} from "./model";
import { cardText } from "./linkedNotes";
import type { ProjectNote } from "../keep-notes/service";
interface Props {
  sources?: ReadonlyMap<string, ProjectNote> | null;
  onNote?: (id: string) => void;
  board: Board;
  people: Portrait[];
  busy: boolean;
  present: boolean;
  connecting: boolean;
  selected: Set<string>;
  onSelected: (ids: Set<string>) => void;
  onCommit: (board: Board) => Promise<void>;
  onPortrait: (id: string) => void;
  onFolder: (portrait: Portrait) => void;
  onEdge: (id: string) => void;
  onAddPortrait: (id: string, x: number, y: number) => void;
  fitToken: number;
  onZoom: (scale: number) => void;
}
type Gesture = {
  kind: "pan" | "move" | "resize" | "box";
  x: number;
  y: number;
  camera: Camera;
  ids: Set<string>;
  node?: DeskNode;
  dx: number;
  dy: number;
};
export function DeskCanvas(p: Props) {
  const viewport = useRef<HTMLDivElement>(null),
    gesture = useRef<Gesture | null>(null),
    cameraRef = useRef<Camera>({ x: 40, y: 40, scale: 1 });
  const [camera, setCamera] = useState(cameraRef.current),
    [preview, setPreview] = useState<DeskNode[] | null>(null),
    [space, setSpace] = useState(false),
    [dragging, setDragging] = useState(false),
    [box, setBox] = useState<{
      x: number;
      y: number;
      w: number;
      h: number;
    } | null>(null),
    [startLink, setStartLink] = useState<string | null>(null),
    [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const changeCamera = (value: Camera) => {
    cameraRef.current = value;
    setCamera(value);
    p.onZoom(value.scale);
  };
  const doFit = () => {
    const v = viewport.current;
    if (v) changeCamera(fit(p.board.nodes, v.clientWidth, v.clientHeight));
  };
  const fitRef = useRef(doFit);
  fitRef.current = doFit;
  useEffect(() => {
    fitRef.current();
  }, [p.board.id, p.fitToken, p.present]);
  useEffect(() => {
    setStartLink(null);
  }, [p.connecting, p.board.id]);
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const c = cameraRef.current,
        r = element.getBoundingClientRect();
      if (event.ctrlKey || event.metaKey)
        changeCamera(
          zoomAt(
            c,
            event.clientX - r.left,
            event.clientY - r.top,
            c.scale * Math.exp(-event.deltaY * 0.002),
          ),
        );
      else
        changeCamera({
          ...c,
          x: Math.max(-100000, Math.min(100000, c.x - event.deltaX)),
          y: Math.max(-100000, Math.min(100000, c.y - event.deltaY)),
        });
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  });
  useEffect(() => {
    const blur = () => {
      setSpace(false);
      gesture.current = null;
      setDragging(false);
      setPreview(null);
      setBox(null);
    };
    window.addEventListener("blur", blur);
    return () => window.removeEventListener("blur", blur);
  }, []);
  const world = (x: number, y: number) => {
    const r = viewport.current!.getBoundingClientRect(),
      c = cameraRef.current;
    return { x: (x - r.left - c.x) / c.scale, y: (y - r.top - c.y) / c.scale };
  };
  const begin = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || p.busy) return;
    const target = event.target as HTMLElement,
      nodeEl = target.closest<HTMLElement>("[data-desk-node]"),
      node = p.board.nodes.find((n) => n.id === nodeEl?.dataset.deskNode);
    setMenu(null);
    if (p.connecting && node && !p.present && !space) {
      event.preventDefault();
      if (startLink && startLink !== node.id) {
        void p.onCommit({
          ...p.board,
          edges: [
            ...p.board.edges,
            {
              id: crypto.randomUUID(),
              from: startLink,
              to: node.id,
              label: "",
            },
          ],
        });
        setStartLink(null);
      } else setStartLink(node.id);
      return;
    }
    if (node && (event.ctrlKey || event.shiftKey) && !space && !p.present) {
      const ids = new Set(p.selected);
      if (ids.has(node.id)) ids.delete(node.id);
      else ids.add(node.id);
      p.onSelected(ids);
      return;
    }
    if (p.present && !space) {
      return;
    }
    event.preventDefault();
    const ids = node
      ? p.selected.has(node.id)
        ? new Set(p.selected)
        : new Set([node.id])
      : new Set(p.selected);
    const kind = space
      ? "pan"
      : node
        ? target.closest("[data-resize]")
          ? "resize"
          : "move"
        : "box";
    if (node && !space) p.onSelected(ids);
    if (kind === "box" && !event.shiftKey) p.onSelected(new Set());
    gesture.current = {
      kind,
      x: event.clientX,
      y: event.clientY,
      camera: cameraRef.current,
      ids: kind === "box" && !event.shiftKey ? new Set() : ids,
      node,
      dx: 0,
      dy: 0,
    };
    (nodeEl ?? event.currentTarget).setPointerCapture(event.pointerId);
    setDragging(kind === "pan");
  };
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    if (!g) return;
    const dx = event.clientX - g.x,
      dy = event.clientY - g.y;
    g.dx = dx / g.camera.scale;
    g.dy = dy / g.camera.scale;
    if (g.kind === "pan")
      changeCamera({ ...g.camera, x: g.camera.x + dx, y: g.camera.y + dy });
    if (g.kind === "move")
      setPreview(moveNodes(p.board.nodes, g.ids, g.dx, g.dy));
    if (g.kind === "resize" && g.node)
      setPreview(
        p.board.nodes.map((n) =>
          n.id === g.node?.id
            ? {
                ...n,
                w: Math.max(40, Math.min(2400, n.w + g.dx)),
                h: Math.max(40, Math.min(2400, n.h + g.dy)),
              }
            : n,
        ),
      );
    if (g.kind === "box") {
      const a = world(g.x, g.y),
        b = world(event.clientX, event.clientY),
        rectangle = {
          x: Math.min(a.x, b.x),
          y: Math.min(a.y, b.y),
          w: Math.abs(b.x - a.x),
          h: Math.abs(b.y - a.y),
        };
      setBox(rectangle);
      p.onSelected(
        new Set([
          ...g.ids,
          ...p.board.nodes
            .filter(
              (n) =>
                n.kind !== "group" &&
                n.x < rectangle.x + rectangle.w &&
                n.x + n.w > rectangle.x &&
                n.y < rectangle.y + rectangle.h &&
                n.y + n.h > rectangle.y,
            )
            .map((n) => n.id),
        ]),
      );
    }
  };
  const finish = (cancel = false) => {
    const g = gesture.current;
    gesture.current = null;
    setDragging(false);
    setBox(null);
    if (g && !cancel && preview && (g.dx !== 0 || g.dy !== 0))
      void p.onCommit({ ...p.board, nodes: preview });
    if (
      !cancel &&
      g?.kind === "move" &&
      g.dx === 0 &&
      g.dy === 0 &&
      g.node?.noteId &&
      canOpen(g.node.noteId)
    )
      p.onNote?.(g.node.noteId);
    setPreview(null);
  };
  const canOpen = (id: string) =>
    Boolean(
      p.sources?.has(id) &&
      p.sources.get(id)?.state !== "trash" &&
      !p.busy &&
      !p.present,
    );
  const nodes = preview ?? p.board.nodes,
    people = new Map(p.people.map((person) => [person.id, person]));
  return (
    <div
      ref={viewport}
      tabIndex={0}
      aria-label="Director canvas"
      className={`desk-canvas ${space ? "hand" : ""} ${dragging ? "grabbing" : ""} ${p.connecting ? "connecting" : ""}`}
      style={{ backgroundColor: p.board.background }}
      onPointerDown={begin}
      onPointerMove={move}
      onPointerUp={() => finish()}
      onPointerCancel={() => finish(true)}
      onKeyDown={(event) => {
        if (event.code === "Space") {
          event.preventDefault();
          setSpace(true);
        }
        if (event.key === "Escape") {
          finish(true);
          setStartLink(null);
          setMenu(null);
        }
      }}
      onKeyUp={(event) => {
        if (event.code === "Space") setSpace(false);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setMenu({
          x: Math.min(event.clientX, window.innerWidth - 190),
          y: Math.min(event.clientY, window.innerHeight - 80),
        });
      }}
      onDragOver={(event) => {
        if (
          event.dataTransfer.types.includes("application/organisation-portrait")
        ) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }
      }}
      onDrop={(event) => {
        const id = event.dataTransfer.getData(
          "application/organisation-portrait",
        );
        if (id && !p.busy && !p.present) {
          event.preventDefault();
          const point = world(event.clientX, event.clientY);
          p.onAddPortrait(id, point.x, point.y);
        }
      }}
    >
      <div
        className="desk-world"
        style={{
          transform: `translate(${camera.x}px,${camera.y}px) scale(${camera.scale})`,
        }}
      >
        <svg className="desk-connections" aria-label="Canvas connections">
          <defs>
            <marker
              id="desk-arrow"
              markerWidth="10"
              markerHeight="8"
              refX="8"
              refY="4"
              orient="auto"
            >
              <path d="M0,0 L9,4 L0,8" fill="#7D6956" />
            </marker>
          </defs>
          {p.board.edges.map((edge) => {
            const a = nodes.find((n) => n.id === edge.from),
              b = nodes.find((n) => n.id === edge.to);
            if (!a || !b) return null;
            const ends = lineEnds(a, b);
            return (
              <g
                key={edge.id}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => !p.present && p.onEdge(edge.id)}
              >
                <line
                  {...ends}
                  stroke="#7D6956"
                  strokeWidth="3"
                  markerEnd="url(#desk-arrow)"
                  style={{ pointerEvents: "stroke", cursor: "pointer" }}
                />
              </g>
            );
          })}
        </svg>
        {[
          ...nodes.filter((n) => n.kind === "group"),
          ...nodes.filter((n) => n.kind !== "group"),
        ].map((node) => {
          const content = cardText(node, p.sources ?? null);
          const person = node.portraitId
              ? people.get(node.portraitId)
              : undefined,
            path =
              node.kind === "portrait"
                ? person?.thumbnailPath
                : node.source_path;
          return (
            <div
              key={node.id}
              data-desk-node={node.id}
              role="button"
              tabIndex={p.present ? -1 : 0}
              aria-label={
                node.kind === "portrait"
                  ? `Canvas portrait ${person?.displayName ?? "Unavailable portrait"}`
                  : `Canvas ${node.kind} ${content.title}`
              }
              aria-pressed={p.selected.has(node.id)}
              className={`desk-object desk-${node.kind} ${p.selected.has(node.id) && !p.present ? "selected" : ""} ${startLink === node.id ? "link-start" : ""}`}
              style={{
                left: node.x,
                top: node.y,
                width: node.w,
                height: node.h,
                backgroundColor:
                  node.kind === "group"
                    ? `${node.color}38`
                    : node.kind === "note" || node.kind === "swatch"
                      ? node.color
                      : "#FFFDFC",
              }}
              onDoubleClick={() => {
                if (person && !p.present) p.onPortrait(person.id);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  if (node.noteId && canOpen(node.noteId))
                    p.onNote?.(node.noteId);
                  else p.onSelected(new Set([node.id]));
                }
              }}
            >
              {(node.kind === "portrait" || node.kind === "image") && (
                <div className="desk-media">
                  <span>
                    {node.kind === "portrait" && !person
                      ? "Portrait unavailable"
                      : "Image unavailable"}
                  </span>
                  {path && (
                    <img
                      src={convertFileSrc(path)}
                      alt={person?.displayName ?? node.title}
                      draggable={false}
                      onError={(event) => {
                        event.currentTarget.style.display = "none";
                      }}
                    />
                  )}
                </div>
              )}
              <div className="desk-copy">
                <strong>
                  {node.kind === "portrait"
                    ? (person?.displayName ?? "Portrait unavailable")
                    : content.title}
                </strong>
                {node.kind === "portrait" && node.title && (
                  <small>{node.title}</small>
                )}
                {node.noteId && <small>Linked note</small>}
                {content.body && <p>{content.body}</p>}
              </div>
              {!p.present && person && (
                <button
                  className="desk-folder"
                  aria-label={`Open folder for ${person.displayName}`}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() => p.onFolder(person)}
                >
                  ↗
                </button>
              )}
              {!p.present && p.selected.has(node.id) && (
                <span
                  data-resize="true"
                  className="desk-resize"
                  aria-label="Resize item"
                />
              )}
            </div>
          );
        })}
        {p.board.edges
          .filter((edge) => edge.label)
          .map((edge) => {
            const a = nodes.find((node) => node.id === edge.from),
              b = nodes.find((node) => node.id === edge.to);
            if (!a || !b) return null;
            const ends = lineEnds(a, b);
            return (
              <button
                key={edge.id}
                className="desk-edge-label"
                title={edge.label}
                aria-label={`Connection label ${edge.label}`}
                style={{
                  left: (ends.x1 + ends.x2) / 2,
                  top: (ends.y1 + ends.y2) / 2 - 18,
                }}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={() => !p.present && p.onEdge(edge.id)}
              >
                {edge.label}
              </button>
            );
          })}
        {box && (
          <div
            className="desk-selection"
            style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
          />
        )}
      </div>
      {!p.present && (
        <div className="desk-canvas-hint">
          {p.connecting
            ? startLink
              ? "Click the other item to connect"
              : "Click two items to connect"
            : "Drag to arrange · Ctrl/Shift-click to select · Space-drag to pan · Ctrl-scroll to zoom"}
        </div>
      )}
      {menu && (
        <div
          className="desk-context"
          role="menu"
          style={{ position: "fixed", left: menu.x, top: menu.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <button
            role="menuitem"
            onClick={() => {
              doFit();
              setMenu(null);
            }}
          >
            Fit on Screen
          </button>
          <button role="menuitem" onClick={() => setMenu(null)}>
            Close menu
          </button>
        </div>
      )}
    </div>
  );
}
