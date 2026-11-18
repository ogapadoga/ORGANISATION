import type { ProjectNote } from "../keep-notes/service";
import type { DeskNode } from "./model";

export function noteText(note: ProjectNote) {
  return [
    note.body,
    ...note.items.map((i) => (i.checked ? "☑ " : "☐ ") + i.text),
  ]
    .filter(Boolean)
    .join("\n");
}
export function cardText(
  node: DeskNode,
  notes: ReadonlyMap<string, ProjectNote> | null,
) {
  if (!node.noteId) return { title: node.title, body: node.body };
  const source = notes?.get(node.noteId);
  if (!source || source.state === "trash")
    return {
      title: notes ? "Linked note unavailable" : "Loading linked note…",
      body: "",
    };
  return { title: source.title || "Untitled note", body: noteText(source) };
}
