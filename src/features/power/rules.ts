import type { Portrait } from "../../types/domain";
import {
  emptyRule,
  type FieldRange,
  type PowerData,
  type RoomRule,
} from "./types";
import { emptyWorkspace, type WorkspaceSnapshot } from "../workspace/types";

function isRange(value: unknown): value is FieldRange {
  return (
    typeof value === "object" &&
    value !== null &&
    "fieldId" in value &&
    typeof value.fieldId === "string" &&
    "min" in value &&
    typeof value.min === "string" &&
    "max" in value &&
    typeof value.max === "string" &&
    !!(value.min || value.max)
  );
}

function comparable(value: string | undefined, kind: string | undefined) {
  if (!value?.trim()) return NaN;
  if (kind === "number") {
    const number = Number(value);
    return Number.isFinite(number) ? number : NaN;
  }
  if (kind !== "date" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) &&
    new Date(time).toISOString().slice(0, 10) === value
    ? time
    : NaN;
}
export function readRule(raw: string): RoomRule {
  const invalid = { ...emptyRule, query: "\u0000" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return invalid;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    return invalid;
  const v = parsed as Record<string, unknown>;
  const { query, minRating, decision, tagIds, tagMode, folder, projectId } = v;
  if (
    typeof query !== "string" ||
    query.length > 500 ||
    typeof minRating !== "number" ||
    !Number.isInteger(minRating) ||
    minRating < 0 ||
    minRating > 5 ||
    !Array.isArray(tagIds) ||
    !tagIds.every((id: unknown) => typeof id === "string") ||
    tagIds.length > 100
  )
    return invalid;
  if (
    decision !== "any" &&
    decision !== "pick" &&
    decision !== "reject" &&
    decision !== "undecided"
  )
    return invalid;
  if (tagMode !== "all" && tagMode !== "any") return invalid;
  if (
    folder !== "any" &&
    folder !== "available" &&
    folder !== "unavailable" &&
    folder !== "unlinked"
  )
    return invalid;
  if (projectId !== null && typeof projectId !== "string") return invalid;
  const { excludedTagIds = [], fieldRanges = [] } = v;
  if (
    !Array.isArray(excludedTagIds) ||
    excludedTagIds.length > 100 ||
    !excludedTagIds.every((id) => typeof id === "string") ||
    !Array.isArray(fieldRanges) ||
    fieldRanges.length > 50 ||
    !fieldRanges.every(isRange)
  )
    return invalid;
  return {
    query,
    minRating,
    decision,
    tagIds,
    tagMode,
    folder,
    projectId,
    excludedTagIds,
    fieldRanges,
  };
}
export function roomPeople(
  people: Portrait[],
  data: PowerData,
  rule: RoomRule,
  workspace: Pick<WorkspaceSnapshot, "fields" | "values"> = emptyWorkspace,
) {
  const ranges = rule.fieldRanges.map(({ fieldId, min, max }) => {
    const kind = workspace.fields.find((field) => field.id === fieldId)?.kind;
    return {
      fieldId,
      kind,
      min: min ? comparable(min, kind) : -Infinity,
      max: max ? comparable(max, kind) : Infinity,
    };
  });
  const reviews = new Map(data.portrait_reviews.map((r) => [r.portrait_id, r])),
    members = new Map(
      data.project_people
        .filter((m) => m.project_id === rule.projectId)
        .map((m) => [m.portrait_id, m]),
    );
  return people.filter((p) => {
    if (rule.projectId && !members.has(p.id)) return false;
    if (rule.excludedTagIds.some((id) => p.tagIds?.includes(id))) return false;
    if (
      !ranges.every(({ fieldId, kind, min, max }) => {
        const value = comparable(workspace.values[p.id]?.[fieldId], kind);
        return value >= min && value <= max;
      })
    )
      return false;
    const review = rule.projectId ? members.get(p.id) : reviews.get(p.id);
    if (
      (review?.rating ?? 0) < rule.minRating ||
      (rule.decision !== "any" &&
        (review?.decision ?? "undecided") !== rule.decision)
    )
      return false;
    if (
      rule.query &&
      !`${p.displayName} ${p.notes}`
        .toLowerCase()
        .includes(rule.query.toLowerCase())
    )
      return false;
    if (
      rule.tagIds.length &&
      !(rule.tagMode === "all"
        ? rule.tagIds.every((t) => p.tagIds?.includes(t))
        : rule.tagIds.some((t) => p.tagIds?.includes(t)))
    )
      return false;
    return (
      rule.folder === "any" ||
      (rule.folder === "unlinked" && !p.linkedFolderPath) ||
      (rule.folder === "available" &&
        !!p.linkedFolderPath &&
        p.lastFolderStatus === "available") ||
      (rule.folder === "unavailable" &&
        !!p.linkedFolderPath &&
        !!p.lastFolderStatus &&
        p.lastFolderStatus !== "available" &&
        p.lastFolderStatus !== "unknown")
    );
  });
}
export function colourDistance(a: string, b: string) {
  if (!/^#[\da-f]{6}$/i.test(a) || !/^#[\da-f]{6}$/i.test(b)) return Infinity;
  const rgb = (s: string) =>
    [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const x = rgb(a),
    y = rgb(b);
  return Math.sqrt(x.reduce((sum, v, i) => sum + (v - y[i]) ** 2, 0));
}
