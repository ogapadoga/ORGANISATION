import type { Portrait } from "../../types/domain";
import {
  defaultFilters,
  type Filters,
  type WorkspaceSnapshot,
  type ViewState,
} from "./types";
export function matchesPortrait(
  p: Portrait,
  query: string,
  f: Filters,
  workspace: WorkspaceSnapshot,
  now = Date.now(),
) {
  const values = workspace.values[p.id] ?? {};
  if (
    !`${p.displayName}\n${p.notes}\n${Object.values(values).join("\n")}`
      .toLocaleLowerCase()
      .includes(query.trim().toLocaleLowerCase())
  )
    return false;
  if (
    (f.photo === "missing" && p.thumbnailPath) ||
    (f.photo === "present" && !p.thumbnailPath)
  )
    return false;
  if (
    f.unnamed &&
    !/^(?:unnamed|portrait|dummy(?:\s+\w+)?)\s+\d+$/i.test(p.displayName.trim())
  )
    return false;
  if (f.folder === "unlinked" && p.linkedFolderPath) return false;
  if (
    f.folder === "available" &&
    (!p.linkedFolderPath || p.lastFolderStatus !== "available")
  )
    return false;
  if (
    f.folder === "unknown" &&
    (!p.linkedFolderPath ||
      (p.lastFolderStatus && p.lastFolderStatus !== "unknown"))
  )
    return false;
  if (
    f.folder === "unavailable" &&
    (!p.linkedFolderPath ||
      !p.lastFolderStatus ||
      ["available", "unknown"].includes(p.lastFolderStatus))
  )
    return false;
  const tags = p.tagIds ?? [];
  if (f.untagged && tags.length) return false;
  if (
    f.tags.length &&
    !(f.tagMode === "all"
      ? f.tags.every((id) => tags.includes(id))
      : f.tags.some((id) => tags.includes(id)))
  )
    return false;
  if (f.days) {
    const stamp = Date.parse(
      p.createdAt.replace(" ", "T") + (p.createdAt.endsWith("Z") ? "" : "Z"),
    );
    if (!Number.isFinite(stamp) || stamp < now - f.days * 86400000)
      return false;
  }
  if (
    f.fieldId &&
    !(values[f.fieldId] ?? "")
      .toLocaleLowerCase()
      .includes(f.fieldValue.toLocaleLowerCase())
  )
    return false;
  if (f.shortlist && !workspace.shortlist.includes(p.id)) return false;
  return true;
}
export function filtersActive(f: Filters) {
  return JSON.stringify(f) !== JSON.stringify(defaultFilters);
}
function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
export function parseFilters(value: unknown): Filters {
  const v = record(value) ?? {};
  return {
    photo: ["any", "missing", "present"].includes(String(v.photo))
      ? (v.photo as Filters["photo"])
      : "any",
    unnamed: v.unnamed === true,
    folder: ["any", "unlinked", "unavailable", "available", "unknown"].includes(
      String(v.folder),
    )
      ? (v.folder as Filters["folder"])
      : "any",
    tags: Array.isArray(v.tags)
      ? v.tags
          .filter((id): id is string => typeof id === "string")
          .slice(0, 1000)
      : [],
    tagMode: v.tagMode === "any" ? "any" : "all",
    untagged: v.untagged === true,
    days: [1, 7, 30, 90].includes(Number(v.days)) ? Number(v.days) : 0,
    fieldId: typeof v.fieldId === "string" ? v.fieldId : "",
    fieldValue:
      typeof v.fieldValue === "string" ? v.fieldValue.slice(0, 2000) : "",
    shortlist: v.shortlist === true,
  };
}
export function parseView(value: unknown): ViewState | null {
  const v = record(value);
  if (!v || !["portraits", "tags"].includes(String(v.page))) return null;
  const size = Number(v.size),
    left = Number(v.left),
    top = Number(v.top);
  if (
    !Number.isFinite(size) ||
    size < (v.page === "tags" ? 72 : 1) ||
    size > 1600 ||
    !Number.isFinite(left) ||
    !Number.isFinite(top) ||
    Math.abs(left) > 1e7 ||
    Math.abs(top) > 1e7
  )
    return null;
  return {
    page: v.page as ViewState["page"],
    ...(typeof v.cataloguePage === "string" && {
      cataloguePage: v.cataloguePage,
    }),
    framed: v.framed === true,
    tagId: typeof v.tagId === "string" ? v.tagId : null,
    focus: typeof v.focus === "string" ? v.focus : null,
    query: typeof v.query === "string" ? v.query.slice(0, 2000) : "",
    size: Math.round(size),
    left,
    top,
    filters: parseFilters(v.filters),
    tagSource: typeof v.tagSource === "string" ? v.tagSource : "",
    tagSecondary: typeof v.tagSecondary === "string" ? v.tagSecondary : "",
    tagSort: [
      "name",
      "reverse",
      "created",
      "updated",
      "column",
      "manual",
    ].includes(String(v.tagSort))
      ? String(v.tagSort)
      : "name",
  };
}
