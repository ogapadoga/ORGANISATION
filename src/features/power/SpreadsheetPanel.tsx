import { userMessage } from "../../services/errors";
import { useRef, useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { Section } from "../../types/domain";
import type { Tag } from "../tags/types";
import type { WorkspaceSnapshot } from "../workspace/types";
import type { SheetRow } from "./types";
import { usePowerContext } from "./PowerContext";
import { powerApi } from "./service";
import { readCatalogueCsv, writeCatalogueCsv } from "./csv";
function parseTagLabels(raw: string): string[] {
  if (!raw.trim().startsWith("[")) return raw.split(";");
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || !parsed.every((v) => typeof v === "string"))
    throw new Error("Collections must be a text list.");
  return parsed;
}
export function SpreadsheetPanel({
  sections,
  tags,
  workspace,
}: {
  sections: Section[];
  tags: Tag[];
  workspace: WorkspaceSnapshot;
}) {
  const power = usePowerContext()!,
    [matrix, setMatrix] = useState<string[][]>([]),
    [mapping, setMapping] = useState<Record<string, string>>({}),
    [preview, setPreview] = useState<SheetRow[]>([]),
    [destination, setDestination] = useState(sections[0]?.id ?? ""),
    [message, setMessage] = useState(""),
    [applying, setApplying] = useState(false),
    [ack, setAck] = useState(false);
  const pending = useRef(false);
  const blocked = power.busy || applying;
  const fields = [
    { id: "id", name: "Stable ID" },
    { id: "name", name: "Name" },
    { id: "category", name: "Category" },
    { id: "folder", name: "Folder" },
    { id: "notes", name: "Notes" },
    { id: "tags", name: "Collections (; separated)" },
    ...workspace.fields.map((f) => ({
      id: `field:${f.id}`,
      name: `Field: ${f.name}`,
    })),
  ];
  const [pasted, setPasted] = useState("");
  function discardPreview() {
    setMatrix([]);
    setPreview([]);
    setAck(false);
  }
  function loadText(text: string) {
    discardPreview();
    const rows = readCatalogueCsv(text);
    if (rows.length < 2)
      throw new Error("Choose CSV with a header and at least one data row.");
    setMatrix(rows);
    const match: Record<string, string> = {};
    for (const field of fields) {
      const index = rows[0].findIndex(
        (h) =>
          h.toLowerCase() === field.id.toLowerCase() ||
          h.toLowerCase() === field.name.toLowerCase() ||
          (field.id === "name" && h.toLowerCase() === "display_name"),
      );
      match[field.id] = index < 0 ? "" : String(index);
    }
    setMapping(match);
    setPreview([]);
    setMessage("");
  }
  async function choose() {
    try {
      const path = await open({
        multiple: false,
        filters: [{ name: "CSV spreadsheet", extensions: ["csv"] }],
      });
      if (typeof path !== "string") return;
      discardPreview();
      loadText(await power.task(() => powerApi.csv(path), false));
    } catch (e) {
      setMessage(userMessage(e));
    }
  }
  function prepare() {
    try {
      if (mapping.name === "" || mapping.name === undefined)
        throw new Error("Map the Name column first.");
      const seen = new Set<string>();
      const peopleById = new Map(
        power.people.map((person) => [person.id, person]),
      );
      const rows = matrix.slice(1).map((cells, index) => {
        const get = (key: string) =>
            mapping[key] !== undefined && mapping[key] !== ""
              ? (cells[Number(mapping[key])] ?? "")
              : "",
          supplied = get("id").trim(),
          existing = peopleById.get(supplied);
        if (supplied && !existing)
          throw new Error(
            `Row ${index + 2}: the supplied ID is unknown. Leave ID blank to add a new portrait.`,
          );
        const id = existing?.id ?? crypto.randomUUID();
        if (seen.has(id))
          throw new Error(`Row ${index + 2}: repeated stable ID.`);
        seen.add(id);
        const category = get("category").trim();
        const named = sections.filter(
          (s) => s.name.toLowerCase() === category.toLowerCase(),
        );
        const exact = sections.find((s) => s.id === category);
        const section = category
          ? (exact ??
            named.find((s) => s.id === existing?.sectionId) ??
            (named.length === 1 ? named[0] : undefined))
          : sections.find((s) => s.id === (existing?.sectionId ?? destination));
        if (!section && named.length > 1 && category)
          throw new Error(
            `Row ${index + 2}: more than one column is named ${category}. Use its column ID from an exported CSV.`,
          );
        if (!section) throw new Error(`Row ${index + 2}: unknown category.`);
        const tagIds = mapping.tags
          ? parseTagLabels(get("tags"))
              .map((t) => t.trim())
              .filter(Boolean)
              .map((label) => {
                const tag = tags.find(
                  (t) =>
                    t.id === label ||
                    t.name.toLowerCase() === label.toLowerCase(),
                );
                if (!tag)
                  throw new Error(
                    `Row ${index + 2}: unknown collection ${label}. Create it in Collections first.`,
                  );
                return tag.id;
              })
          : (existing?.tagIds ?? []);
        const values: Record<string, string> = {};
        for (const field of workspace.fields) {
          if (
            mapping[`field:${field.id}`] !== undefined &&
            mapping[`field:${field.id}`] !== ""
          )
            values[field.id] = get(`field:${field.id}`);
        }
        return {
          id,
          previousName: existing?.displayName ?? null,
          previous: existing
            ? {
                sectionId: existing.sectionId,
                folder: existing.linkedFolderPath,
                notes: existing.notes,
                tags: [...(existing.tagIds ?? [])],
                fields: Object.fromEntries(
                  Object.keys(values).map((id) => [
                    id,
                    workspace.values[existing.id]?.[id] ?? "",
                  ]),
                ),
              }
            : null,
          name: get("name"),
          sectionId: section.id,
          folder:
            mapping.folder !== "" && mapping.folder !== undefined
              ? get("folder") || null
              : (existing?.linkedFolderPath ?? null),
          notes:
            mapping.notes !== "" && mapping.notes !== undefined
              ? get("notes")
              : (existing?.notes ?? ""),
          tags: [...new Set(tagIds)],
          fields: values,
        };
      });
      setPreview(rows);
      setAck(false);
      setMessage("");
    } catch (e) {
      setPreview([]);
      setMessage(userMessage(e));
    }
  }
  async function exportCsv() {
    try {
      const path = await save({
        defaultPath: "ORGANISATION-catalogue.csv",
        filters: [{ name: "CSV spreadsheet", extensions: ["csv"] }],
      });
      if (!path) return;
      const header = [
        "id",
        "name",
        "category",
        "folder",
        "notes",
        "tags",
        ...workspace.fields.map((f) => `field:${f.id}`),
      ];
      const data = power.people.map((p) => [
        p.id,
        p.displayName,
        p.sectionId,
        p.linkedFolderPath ?? "",
        p.notes,
        JSON.stringify(
          (p.tagIds ?? []).map(
            (id) => tags.find((t) => t.id === id)?.name ?? id,
          ),
        ),
        ...workspace.fields.map((f) => workspace.values[p.id]?.[f.id] ?? ""),
      ]);
      await power.task(
        () => powerApi.csv(path, writeCatalogueCsv(header, data)),
        false,
      );
      setMessage(`Exported ${data.length} portraits.`);
    } catch (e) {
      setMessage(userMessage(e));
    }
  }
  async function apply() {
    if (pending.current || power.busy || !ack || !preview.length) return;
    pending.current = true;
    setApplying(true);
    try {
      if (await power.run({ kind: "sheet", rows: preview })) {
        setMessage(`Saved ${preview.length} spreadsheet rows.`);
        setPreview([]);
        setMatrix([]);
        setAck(false);
      }
    } finally {
      pending.current = false;
      setApplying(false);
    }
  }
  return (
    <section className="power-panel">
      <h2>Spreadsheet import / export</h2>
      <p>
        Export CSV for Excel, then map columns and review a batch before saving.
        Existing records match only by stable ID; blank IDs create new
        portraits. Unmapped properties stay unchanged. Photos are never replaced
        by a spreadsheet.
      </p>
      <div className="power-row">
        <button disabled={blocked} onClick={() => void choose()}>
          Open CSV…
        </button>
        <button disabled={blocked} onClick={() => void exportCsv()}>
          Export catalogue CSV…
        </button>
        <label>
          New portrait destination
          <select
            disabled={blocked}
            value={destination}
            onChange={(e) => {
              setDestination(e.target.value);
              setPreview([]);
            }}
          >
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <details>
        <summary>Paste CSV text</summary>
        <textarea
          disabled={blocked}
          aria-label="CSV text"
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
          placeholder="id,name,notes…"
        />
        <button
          disabled={!pasted.trim() || blocked}
          onClick={() => {
            try {
              loadText(pasted);
            } catch (e) {
              setMessage(userMessage(e));
            }
          }}
        >
          Load pasted CSV
        </button>
      </details>
      {matrix.length > 0 && (
        <>
          <h3>Map spreadsheet columns</h3>
          <div className="power-row">
            {fields.map((field) => (
              <label key={field.id}>
                {field.name}
                <select
                  disabled={blocked}
                  aria-label={`Map ${field.name}`}
                  value={mapping[field.id] ?? ""}
                  onChange={(e) => {
                    setMapping({ ...mapping, [field.id]: e.target.value });
                    setPreview([]);
                  }}
                >
                  <option value="">Leave unchanged / default</option>
                  {matrix[0].map((h, i) => (
                    <option key={i} value={i}>
                      {h || `Column ${i + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <button disabled={blocked} onClick={prepare}>
            Preview {matrix.length - 1} rows
          </button>
        </>
      )}
      {preview.length > 0 && (
        <>
          <h3>
            {preview.filter((r) => r.previousName === null).length} new ·{" "}
            {preview.filter((r) => r.previousName !== null).length} updates
          </h3>
          <div className="power-preview">
            <table>
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Name</th>
                  <th>Category</th>
                  <th>Folder</th>
                  <th>Collections</th>
                </tr>
              </thead>
              <tbody>
                {preview.slice(0, 100).map((row) => (
                  <tr key={row.id}>
                    <td>{row.previousName === null ? "Add" : "Update"}</td>
                    <td>
                      {row.previousName && `${row.previousName} → `}
                      {row.name}
                    </td>
                    <td>
                      {sections.find((s) => s.id === row.sectionId)?.name}
                    </td>
                    <td>{row.folder ?? "Unlinked"}</td>
                    <td>
                      {row.tags
                        .map((id) => tags.find((t) => t.id === id)?.name)
                        .join(", ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="power-hint">
            Showing the first {Math.min(100, preview.length)} of{" "}
            {preview.length} rows. The entire batch saves atomically and can be
            undone.
          </p>
          <label>
            <input
              type="checkbox"
              disabled={blocked}
              checked={ack}
              onChange={(e) => setAck(e.target.checked)}
            />
            Apply this reviewed batch of {preview.length} rows
          </label>
          <button disabled={!ack || blocked} onClick={() => void apply()}>
            Apply spreadsheet
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
