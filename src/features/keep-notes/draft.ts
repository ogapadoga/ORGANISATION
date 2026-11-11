import type { ProjectNote } from "./service";
import { validDraft, validNote, type NoteDraft } from "./draftCodec";
export type { NoteDraft } from "./draftCodec";
let namespace = "organisation-keep-drafts";
let active: (() => Promise<void>) | null = null;
let fault = "";
const failedWrites = new Set<string>();
export const registerNotesFlush = (flush: () => Promise<void>) => {
  active = flush;
  return () => {
    if (active === flush) active = null;
  };
};
export const flushKeepNotes = async () => {
  await active?.();
};
const equal = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
const content = (v: ProjectNote) => [
  v.id,
  v.title,
  v.body,
  v.items.map((i) => [i.id, i.text, i.checked]),
  v.labels,
  v.color,
  v.pinned,
  v.state,
  v.position,
];
const sameContent = (a: ProjectNote, b: ProjectNote) =>
  equal(content(a), content(b));
function failed(message: string) {
  fault = message;
  window.dispatchEvent(new Event("organisation-notes-recovery"));
}
const unavailable = () =>
  failed(
    "Notes recovery storage could not be read, written or cleared (it may be unavailable or full). Existing recovery data was retained. Keep this editor open, retry after freeing storage, or copy current text before closing.",
  );
function read() {
  let raw: string | null;
  try {
    raw = localStorage.getItem(namespace);
  } catch (e) {
    unavailable();
    throw e;
  }
  let entries: unknown;
  try {
    entries = JSON.parse(raw ?? "[]");
  } catch {
    failed(
      "The entire Notes recovery JSON is malformed. Its original raw data is retained unchanged; automatic recovery is unavailable. It is not possible to list intact sibling drafts from JSON that cannot be parsed. Preserve the recovery data for manual help and copy any current edits before closing.",
    );
    throw new Error(
      "Malformed Notes recovery JSON; original raw data retained.",
    );
  }
  if (!Array.isArray(entries)) {
    failed(
      "The Notes recovery collection has an invalid shape. Original data is retained unchanged; automatic recovery is unavailable. Preserve it for manual recovery.",
    );
    throw new Error("Invalid Notes recovery collection");
  }
  const valid = entries.filter(validDraft);
  const invalid = entries.filter((v) => !validDraft(v));
  // Duplicate identities are ambiguous; retain them rather than choosing a winner.
  const counts = new Map<string, number>();
  for (const v of valid)
    counts.set(v.draft.id, (counts.get(v.draft.id) ?? 0) + 1);
  const drafts = valid.filter((v) => counts.get(v.draft.id) === 1);
  if (invalid.length || drafts.length !== valid.length)
    failed(
      "Some Notes recovery entries are unreadable or invalid. Their original data is retained; valid sibling drafts can still be recovered. Save or copy valid drafts, and preserve the unreadable data for manual recovery help.",
    );
  return {
    raw,
    entries,
    drafts,
    invalid: unreadable(entries),
  };
}
function unreadable(entries: unknown[]) {
  const counts = new Map<string, number>();
  for (const v of entries)
    if (validDraft(v))
      counts.set(v.draft.id, (counts.get(v.draft.id) ?? 0) + 1);
  return entries.filter((v) => !validDraft(v) || counts.get(v.draft.id) !== 1);
}
// Before rewriting a mixed collection, preserve its exact original string.
// The retained key is outside the legacy array format and never auto-deleted.
function retainOriginal(store: ReturnType<typeof read>) {
  if (!store.invalid.length || store.raw === null) return;
  const key = `${namespace}:unreadable-original`;
  const original = localStorage.getItem(key);
  if (original !== null) {
    const value: unknown = JSON.parse(original);
    if (Array.isArray(value) && equal(unreadable(value), store.invalid)) return;
  }
  const target = original === null ? key : `${key}:${crypto.randomUUID()}`;
  localStorage.setItem(target, store.raw);
  if (localStorage.getItem(target) !== store.raw)
    throw new Error("Original recovery data could not be retained");
}
function write(store: ReturnType<typeof read>, entries: unknown[]) {
  retainOriginal(store);
  if (entries.length === 0) {
    localStorage.removeItem(namespace);
    if (localStorage.getItem(namespace) !== null)
      throw new Error("Removal was not verified");
  } else {
    const raw = JSON.stringify(entries);
    localStorage.setItem(namespace, raw);
    if (localStorage.getItem(namespace) !== raw)
      throw new Error("Recovery write was not verified");
  }
}
export const recoveryDrafts = {
  configure(name: string) {
    namespace = name;
    fault = "";
    failedWrites.clear();
  },
  error: () => fault,
  list(): NoteDraft[] {
    try {
      return read().drafts;
    } catch {
      if (!fault) unavailable();
      return [];
    }
  },
  put(
    kind: string,
    id: string,
    base: ProjectNote | null,
    draft: ProjectNote,
    _title: string,
  ): boolean {
    void _title;
    try {
      const store = read(),
        old = store.drafts.find((v) => v.draft.id === id);
      if (
        store.invalid.some(
          (v) =>
            typeof v === "object" &&
            v !== null &&
            "draft" in v &&
            typeof v.draft === "object" &&
            v.draft !== null &&
            "id" in v.draft &&
            v.draft.id === id,
        )
      )
        throw new Error("Ambiguous recovery identity");
      const entry = { kind, base: old ? old.base : base, draft };
      if (id !== draft.id || !validDraft(entry))
        throw new Error("Invalid note recovery fields");
      write(store, [...store.entries.filter((v) => v !== old), entry]);
      failedWrites.delete(id);
      return true;
    } catch {
      failedWrites.add(id);
      if (!fault.includes("automatic recovery is unavailable")) unavailable();
      return false;
    }
  },
  discard(kind: string, id: string, expected?: NoteDraft): boolean {
    try {
      const store = read(),
        entry = store.drafts.find((v) => v.draft.id === id);
      if (
        kind !== "project_note" ||
        (expected && entry && !equal(entry, expected)) ||
        (!entry && store.invalid.length)
      )
        throw new Error("Recovery entry changed or is unreadable");
      if (entry)
        write(
          store,
          store.entries.filter((v) => v !== entry),
        );
      failedWrites.delete(id);
      return true;
    } catch {
      if (!fault.includes("automatic recovery is unavailable")) unavailable();
      return false;
    }
  },
  acknowledge(
    kind: string,
    id: string,
    saved: ProjectNote,
    sent: ProjectNote = saved,
  ): boolean {
    try {
      if (
        kind !== "project_note" ||
        saved.id !== id ||
        !validNote(saved) ||
        !validNote(sent) ||
        sent.id !== id ||
        failedWrites.has(id)
      )
        throw new Error("Newer input is not safely stored");
      const store = read(),
        entry = store.drafts.find((v) => v.draft.id === id);
      if (!entry) {
        if (store.invalid.length)
          throw new Error("Recovery identity unavailable");
        return true;
      }
      if (
        entry.draft.revision > saved.revision ||
        (entry.base && entry.base.revision > saved.revision)
      )
        return true; // Late, obsolete acknowledgement.
      const replacement = sameContent(entry.draft, sent)
        ? null
        : {
            ...entry,
            base: saved,
            draft: {
              ...entry.draft,
              revision: saved.revision,
              updatedAt: saved.updatedAt,
            },
          };
      write(
        store,
        store.entries.flatMap((v) =>
          v === entry ? (replacement ? [replacement] : []) : [v],
        ),
      );
      return true;
    } catch {
      if (!fault.includes("automatic recovery is unavailable")) unavailable();
      return false;
    }
  },
};
