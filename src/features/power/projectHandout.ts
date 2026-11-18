import type { Portrait } from "../../types/domain";
import {
  renderSheetPage,
  sheetGeometry,
  encodePage,
  type SheetCard,
  type SheetOptions,
} from "../workspace/contactSheet";
import { workspaceApi } from "../workspace/service";
import { writeCsv } from "./csv";
import type { Member } from "./types";

export const handoutFields = {
  name: "Name",
  position: "Roster position",
  rating: "Project rating",
  decision: "Project decision",
  notes: "Project note",
} as const;
export type HandoutField = keyof typeof handoutFields;
export interface HandoutRow {
  person: Portrait;
  values: Record<HandoutField, string>;
}
export function handoutRows(
  members: Member[],
  people: Map<string, Portrait>,
  picks: boolean,
): HandoutRow[] {
  return members.flatMap((m, i) => {
    if (picks && m.decision !== "pick") return [];
    const person = people.get(m.portrait_id);
    if (!person)
      throw new Error(
        "A project portrait is unavailable. Reopen the project and try again.",
      );
    return [
      {
        person,
        values: {
          name: person.displayName,
          position: String(i + 1),
          rating: String(m.rating),
          decision: m.decision,
          notes: m.notes,
        },
      },
    ];
  });
}
export function handoutCsv(rows: HandoutRow[], fields: HandoutField[]) {
  const safe = (text: string) =>
    /^(?:[\t\r\n]|\s*[=+@-])/.test(text) ? "'" + text : text;
  return writeCsv([
    fields.map((f) => handoutFields[f]),
    ...rows.map((r) => fields.map((f) => safe(r.values[f]))),
  ]);
}

function wrappedLines(
  text: string,
  width: number,
  measure: (s: string) => number,
) {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r\n|\n|\r/)) {
    let line = "";
    for (const word of paragraph.split(/\s+/)) {
      if (!word) continue;
      const next = line ? line + " " + word : word;
      if (measure(next) <= width) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = "";
      for (const char of word) {
        if (line && measure(line + char) > width) {
          lines.push(line);
          line = "";
        }
        line += char;
      }
    }
    lines.push(line);
  }
  return lines;
}
const options: SheetOptions = {
  paper: "a4",
  rows: 4,
  columns: 3,
  names: false,
  tags: false,
  quality: "standard",
  title: "Studio contact sheet",
};

export function handoutCards(
  rows: HandoutRow[],
  fields: HandoutField[],
  photos: boolean,
  measure: (s: string) => number,
) {
  const g = sheetGeometry(options);
  const cards: { person: Portrait; card: SheetCard }[] = [];
  for (const row of rows) {
    const lines = fields.flatMap((f) =>
      wrappedLines(
        f === "name"
          ? row.values.name
          : handoutFields[f] + ": " + row.values[f],
        g.cellWidth - 10,
        measure,
      ),
    );
    let offset = 0;
    do {
      const photo = photos && offset === 0;
      const capacity = Math.floor(
        (g.cellHeight * (photo ? 0.41 : 1) - 24) / 23,
      );
      const chunk = lines.slice(offset, offset + capacity - (offset ? 1 : 0));
      cards.push({
        person: row.person,
        card: { photo, lines: offset ? ["Continued", ...chunk] : chunk },
      });
      offset += chunk.length;
    } while (offset < lines.length);
  }
  return cards;
}
export async function exportHandoutPdf(
  path: string,
  rows: HandoutRow[],
  fields: HandoutField[],
  photos: boolean,
) {
  await document.fonts.ready;
  const context = document.createElement("canvas").getContext("2d");
  if (!context) throw new Error("The contact sheet could not be drawn.");
  context.font = "18px Arial";
  const cards = handoutCards(
    rows,
    fields,
    photos,
    (s) => context.measureText(s).width,
  );
  const perPage = sheetGeometry(options).perPage,
    total = Math.ceil(cards.length / perPage);
  if (total > 100)
    throw new Error(
      "This contact sheet exceeds the 100-page PDF limit. Choose fewer fields or export the full roster as CSV.",
    );
  const paths = photos
    ? await workspaceApi.photoSources(
        rows.map((r) => r.person.id),
        false,
      )
    : [];
  const sources = new Map(paths.map((p) => [p.id, p.path]));
  const pages: number[][] = [];
  let missing = 0,
    bytes = 0;
  for (let page = 0; page < total; page++) {
    const slice = cards.slice(page * perPage, (page + 1) * perPage);
    const rendered = await renderSheetPage(
      slice.map((c) => c.person),
      sources,
      new Map(),
      options,
      page,
      total,
      slice.map((c) => c.card),
    );
    missing += rendered.missing;
    const encoded = await encodePage(rendered.canvas, "pdf");
    bytes += encoded.length;
    if (bytes > 50 * 1024 * 1024)
      throw new Error(
        "This contact sheet exceeds 50 MB. Export fewer photos or use CSV.",
      );
    pages.push(encoded);
  }
  await workspaceApi.exportSheet({
    path,
    pages,
    format: "pdf",
    paper: options.paper,
  });
  return missing;
}
