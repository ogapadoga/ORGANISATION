export type Kind = "portrait" | "image" | "note" | "swatch" | "group";
export interface DeskNode {
  id: string;
  kind: Kind;
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  body: string;
  color: string;
  portraitId: string | null;
  noteId?: string;
  source_path: string | null;
  groupId: string | null;
}
export interface Connection {
  id: string;
  from: string;
  to: string;
  label: string;
}
export interface Board {
  id: string;
  name: string;
  background: string;
  nodes: DeskNode[];
  edges: Connection[];
}
export interface BoardView {
  document: Board;
  revision: number;
  canUndo: boolean;
  canRedo: boolean;
}
export interface Camera {
  x: number;
  y: number;
  scale: number;
}
export function newBoard(name: string): Board {
  return {
    id: crypto.randomUUID(),
    name,
    background: "#F5F1EB",
    nodes: [],
    edges: [],
  };
}
export function newNode(kind: Kind, x: number, y: number): DeskNode {
  return {
    id: crypto.randomUUID(),
    kind,
    x,
    y,
    w: kind === "group" ? 460 : kind === "portrait" ? 160 : 240,
    h: kind === "group" ? 340 : kind === "swatch" ? 120 : 240,
    title: kind === "note" ? "New idea" : kind === "group" ? "New group" : "",
    body: "",
    color: kind === "swatch" ? "#C4A85A" : "#FAE0EE",
    portraitId: null,
    source_path: null,
    groupId: null,
  };
}
export function bounds(nodes: DeskNode[]) {
  if (!nodes.length) return { x: 0, y: 0, w: 1000, h: 700 };
  const x = Math.min(...nodes.map((n) => n.x)),
    y = Math.min(...nodes.map((n) => n.y));
  return {
    x,
    y,
    w: Math.max(...nodes.map((n) => n.x + n.w)) - x,
    h: Math.max(...nodes.map((n) => n.y + n.h)) - y,
  };
}
export function fit(nodes: DeskNode[], width: number, height: number): Camera {
  const b = bounds(nodes),
    scale = Math.max(
      0.01,
      Math.min(2, (width - 80) / b.w, (height - 80) / b.h),
    );
  return {
    scale,
    x: (width - b.w * scale) / 2 - b.x * scale,
    y: (height - b.h * scale) / 2 - b.y * scale,
  };
}
export function zoomAt(
  camera: Camera,
  x: number,
  y: number,
  scale: number,
): Camera {
  const next = Math.max(0.01, Math.min(6, scale));
  return {
    scale: next,
    x: x - ((x - camera.x) * next) / camera.scale,
    y: y - ((y - camera.y) * next) / camera.scale,
  };
}
export function moveNodes(
  nodes: DeskNode[],
  selected: Set<string>,
  dx: number,
  dy: number,
) {
  return nodes.map((node) =>
    selected.has(node.id) ||
    (node.groupId !== null && selected.has(node.groupId))
      ? {
          ...node,
          x: Math.max(-20000, Math.min(20000, node.x + dx)),
          y: Math.max(-20000, Math.min(20000, node.y + dy)),
        }
      : node,
  );
}
export function removeNodes(board: Board, ids: Set<string>): Board {
  const nodes = board.nodes
    .filter((n) => !ids.has(n.id))
    .map((n) =>
      n.groupId && ids.has(n.groupId) ? { ...n, groupId: null } : n,
    );
  const remaining = new Set(nodes.map((n) => n.id));
  return {
    ...board,
    nodes,
    edges: board.edges.filter(
      (e) => remaining.has(e.from) && remaining.has(e.to),
    ),
  };
}
export function groupNodes(board: Board, ids: Set<string>): Board {
  const selected = board.nodes.filter(
    (n) => ids.has(n.id) && n.kind !== "group",
  );
  if (!selected.length) return board;
  const b = bounds(selected),
    group = {
      ...newNode(
        "group",
        Math.max(-20000, b.x - 24),
        Math.max(-20000, b.y - 54),
      ),
      w: Math.min(2400, b.w + 48),
      h: Math.min(2400, b.h + 78),
    };
  return {
    ...board,
    nodes: [
      group,
      ...board.nodes.map((n) =>
        ids.has(n.id) && n.kind !== "group" ? { ...n, groupId: group.id } : n,
      ),
    ],
  };
}
export function lineEnds(a: DeskNode, b: DeskNode) {
  const ax = a.x + a.w / 2,
    ay = a.y + a.h / 2,
    bx = b.x + b.w / 2,
    by = b.y + b.h / 2,
    dx = bx - ax,
    dy = by - ay;
  const t = (w: number, h: number) =>
    Math.min(
      dx === 0 ? Infinity : w / 2 / Math.abs(dx),
      dy === 0 ? Infinity : h / 2 / Math.abs(dy),
      1,
    );
  const ta = t(a.w, a.h),
    tb = t(b.w, b.h);
  return {
    x1: ax + dx * ta,
    y1: ay + dy * ta,
    x2: bx - dx * tb,
    y2: by - dy * tb,
  };
}
