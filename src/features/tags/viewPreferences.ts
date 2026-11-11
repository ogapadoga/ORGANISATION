export interface TagView {
  size?: number;
  sort?: string;
}
export function tagViews(value: unknown): Record<string, TagView> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const result: Record<string, TagView> = {};
  for (const [id, raw] of Object.entries(value)) {
    if (!raw || typeof raw !== "object") continue;
    const v = raw as Record<string, unknown>;
    result[id] = {
      ...(typeof v.size === "number" && v.size >= 72 && v.size <= 240
        ? { size: v.size }
        : {}),
      ...(typeof v.sort === "string" &&
      ["name", "reverse", "created", "updated", "column", "manual"].includes(
        v.sort,
      )
        ? { sort: v.sort }
        : {}),
    };
  }
  return result;
}
