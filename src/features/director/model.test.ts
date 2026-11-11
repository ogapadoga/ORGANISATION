import { expect, it } from "vitest";
import {
  bounds,
  fit,
  groupNodes,
  lineEnds,
  moveNodes,
  newBoard,
  newNode,
  removeNodes,
  zoomAt,
} from "./model";
it("keeps a logical point anchored while zooming and fits negative coordinates with even margins", () => {
  const camera = { x: 120, y: -60, scale: 2 },
    point = { x: 420, y: 240 };
  const next = zoomAt(camera, point.x, point.y, 4);
  expect((point.x - next.x) / next.scale).toBe(
    (point.x - camera.x) / camera.scale,
  );
  expect((point.y - next.y) / next.scale).toBe(
    (point.y - camera.y) / camera.scale,
  );
  const nodes = [newNode("note", -400, -300), newNode("note", 500, 300)],
    b = bounds(nodes),
    view = fit(nodes, 1200, 800);
  expect(view.x + b.x * view.scale).toBeGreaterThanOrEqual(39);
  expect(view.y + b.y * view.scale).toBeGreaterThanOrEqual(39);
});
it("moves a group and its members once even when a member is also selected", () => {
  const a = newNode("note", 30, 60),
    b = newNode("swatch", 330, 60),
    board = { ...newBoard("Board"), nodes: [a, b] };
  const grouped = groupNodes(board, new Set([a.id, b.id])),
    group = grouped.nodes[0];
  const moved = moveNodes(grouped.nodes, new Set([group.id, a.id]), 100, 75);
  expect(moved.find((n) => n.id === a.id)?.x).toBe(130);
  expect(moved.find((n) => n.id === b.id)?.y).toBe(135);
  expect(moved[0].x).toBe(group.x + 100);
});
it("removes dangling connections while ungrouping keeps member contents", () => {
  const a = newNode("note", 10, 10),
    b = newNode("note", 400, 10),
    board = {
      ...newBoard("Board"),
      nodes: [a, b],
      edges: [{ id: "edge", from: a.id, to: b.id, label: "related" }],
    };
  expect(removeNodes(board, new Set([a.id])).edges).toEqual([]);
  const grouped = groupNodes(board, new Set([a.id, b.id])),
    ungrouped = removeNodes(grouped, new Set([grouped.nodes[0].id]));
  expect(ungrouped.nodes).toHaveLength(2);
  expect(ungrouped.nodes.every((n) => n.groupId === null)).toBe(true);
  expect(ungrouped.edges).toHaveLength(1);
  const ends = lineEnds(a, b);
  expect(ends.x1).toBe(a.x + a.w);
  expect(ends.x2).toBe(b.x);
});
