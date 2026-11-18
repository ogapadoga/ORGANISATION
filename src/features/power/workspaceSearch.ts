import { boards } from "../../services/boards";
import { notes } from "../keep-notes/service";
import { feedback } from "../feedback/service";
import { director } from "../director/service";

export type SearchTarget =
  | { page: "notes" | "boards" | "portraits"; id: string }
  | { page: "director"; id: string; nodeId?: string }
  | { page: "feedback"; id: string; archived: boolean }
  | { page: "power"; tab: "projects" | "smart"; id: string; memberId?: string };

export interface SearchRecord {
  kind: string;
  name: string;
  text: string;
  target: SearchTarget;
}

export async function loadSearchRecords() {
  const sources: [string, Promise<SearchRecord[]>][] = [
    [
      "Notes",
      notes.load().then((rows) =>
        rows
          .filter((n) => n.state !== "trash")
          .map((n) => ({
            kind: "Note",
            name: n.title || "Untitled note",
            text: [n.body, ...n.items.map((i) => i.text), ...n.labels].join(
              " ",
            ),
            target: { page: "notes", id: n.id },
          })),
      ),
    ],
    [
      "Boards",
      boards.load().then((rows) =>
        rows.map((b) => ({
          kind: "Board",
          name: b.displayTitle || b.displayName || "Untitled item",
          text: [b.displayName, b.notes].join(" "),
          target: { page: "boards", id: b.id },
        })),
      ),
    ],
    [
      "Feedback",
      feedback.load().then((rows) =>
        rows.map((n) => ({
          kind: "Feedback",
          name: n.title || "Untitled feedback",
          text: n.body,
          target: { page: "feedback", id: n.id, archived: n.archived },
        })),
      ),
    ],
    [
      "Director’s Desk",
      director.load().then((rows) =>
        rows.flatMap(({ document: d }): SearchRecord[] => [
          {
            kind: "Canvas",
            name: d.name,
            text: "",
            target: { page: "director", id: d.id },
          },
          ...d.nodes.map((n): SearchRecord => ({
            kind: "Desk card",
            name: `${n.title || n.kind} · ${d.name}`,
            text: n.body,
            target: { page: "director", id: d.id, nodeId: n.id },
          })),
        ]),
      ),
    ],
  ];
  const results = await Promise.allSettled(sources.map(([, load]) => load));
  return {
    records: results.flatMap((r) => (r.status === "fulfilled" ? r.value : [])),
    unavailable: sources
      .filter((_, i) => results[i].status === "rejected")
      .map(([name]) => name),
  };
}

export function matchingExcerpt(text: string, needle: string) {
  if (!needle) return "";
  const flat = text.replace(/\s+/g, " ").trim();
  const at = flat.toLowerCase().indexOf(needle);
  if (at < 0) return "";
  const start = Math.max(0, at - 30),
    end = Math.min(flat.length, Math.max(at + needle.length, start + 92));
  return (
    (start ? "…" : "") + flat.slice(start, end) + (end < flat.length ? "…" : "")
  );
}
