import { noteColors, type ProjectNote } from "./service";
export interface NoteDraft {
  kind: "project_note";
  base: ProjectNote | null;
  draft: ProjectNote;
}
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const keys = (v: Record<string, unknown>, expected: string[]) =>
  Object.keys(v).length === expected.length && expected.every((k) => k in v);
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  !/\s/u.test(v) &&
  /^(?:[0-9a-f]{32}|(?:urn:uuid:)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\{[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\})$/i.test(
    v,
  );
const text = (v: unknown, limit: number): v is string =>
  typeof v === "string" &&
  !v.includes("\0") &&
  Array.from(v).length <= limit &&
  !Array.from(v).some(
    (c) =>
      c.length === 1 && c.charCodeAt(0) >= 0xd800 && c.charCodeAt(0) <= 0xdfff,
  );
const integer = (v: unknown, max = Number.MAX_SAFE_INTEGER) =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= max;
export function validNote(v: unknown): v is ProjectNote {
  if (
    !object(v) ||
    !keys(v, [
      "id",
      "title",
      "body",
      "items",
      "labels",
      "color",
      "pinned",
      "state",
      "position",
      "revision",
      "updatedAt",
    ])
  )
    return false;
  return (
    uuid(v.id) &&
    text(v.title, 200) &&
    text(v.body, 20000) &&
    Array.isArray(v.items) &&
    v.items.length <= 200 &&
    v.items.every(
      (i) =>
        object(i) &&
        keys(i, ["id", "text", "checked"]) &&
        uuid(i.id) &&
        text(i.text, 2000) &&
        typeof i.checked === "boolean",
    ) &&
    new Set(v.items.map((i) => i.id)).size === v.items.length &&
    Array.isArray(v.labels) &&
    v.labels.length <= 20 &&
    v.labels.every(
      (l) =>
        text(l, 40) &&
        !!l.trim() &&
        !Array.from(l).some(
          (c) =>
            c.charCodeAt(0) < 32 ||
            (c.charCodeAt(0) >= 127 && c.charCodeAt(0) <= 159),
        ),
    ) &&
    new Set(v.labels.map((l: string) => l.toLowerCase())).size ===
      v.labels.length &&
    typeof v.color === "string" &&
    noteColors.some((c) => c === v.color) &&
    typeof v.pinned === "boolean" &&
    typeof v.state === "string" &&
    ["active", "archived", "trash"].includes(v.state) &&
    integer(v.position, 1_000_000_000) &&
    integer(v.revision) &&
    integer(v.updatedAt) &&
    new TextEncoder().encode(JSON.stringify(v)).length <= 512 * 1024
  );
}
export function validDraft(v: unknown): v is NoteDraft {
  return (
    object(v) &&
    keys(v, ["kind", "base", "draft"]) &&
    v.kind === "project_note" &&
    validNote(v.draft) &&
    (v.base === null || (validNote(v.base) && v.base.id === v.draft.id))
  );
}
