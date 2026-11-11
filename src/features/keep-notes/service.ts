import { invoke } from "@tauri-apps/api/core";
export interface NoteItem {
  id: string;
  text: string;
  checked: boolean;
}
export interface ProjectNote {
  id: string;
  title: string;
  body: string;
  items: NoteItem[];
  labels: string[];
  color: string;
  pinned: boolean;
  state: "active" | "archived" | "trash";
  position: number;
  revision: number;
  updatedAt: number;
}
export const noteColors = [
  "default",
  "rose",
  "peach",
  "yellow",
  "mint",
  "blue",
  "lavender",
  "gray",
] as const;
export function newNote(checklist = false): ProjectNote {
  return {
    id: crypto.randomUUID(),
    title: "",
    body: "",
    items: checklist
      ? [{ id: crypto.randomUUID(), text: "", checked: false }]
      : [],
    labels: [],
    color: "default",
    pinned: false,
    state: "active",
    position: Date.now() % 1_000_000_000,
    revision: 0,
    updatedAt: 0,
  };
}
export function filterNotes(
  notes: ProjectNote[],
  view: string,
  query: string,
  label: string,
) {
  const words = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  return notes
    .filter(
      (n) =>
        n.state ===
          (view === "archive"
            ? "archived"
            : view === "trash"
              ? "trash"
              : "active") &&
        (view !== "pinned" || n.pinned) &&
        (!label || n.labels.includes(label)) &&
        words.every((w) =>
          [n.title, n.body, ...n.labels, ...n.items.map((i) => i.text)]
            .join(" ")
            .toLocaleLowerCase()
            .includes(w),
        ),
    )
    .sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        a.position - b.position ||
        b.updatedAt - a.updatedAt,
    );
}
export const notes = {
  load: () => invoke<ProjectNote[]>("load_project_notes"),
  save: (value: ProjectNote) =>
    invoke<ProjectNote>("save_project_note", { value }),
  delete: (value: ProjectNote) =>
    invoke<void>("delete_project_note", {
      id: value.id,
      revision: value.revision,
    }),
};
