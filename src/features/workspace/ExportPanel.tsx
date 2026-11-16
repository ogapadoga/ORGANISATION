import { userMessage } from "../../services/errors";
import { useContext, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import type { Portrait, Section } from "../../types/domain";
import type { Tag } from "../tags/types";
import { SelectionContext } from "./useSelection";
import { WorkspaceContext } from "./WorkspaceContext";
import { workspaceApi } from "./service";
import { beginWorkspaceTask } from "./pending";
import {
  encodePage,
  renderSheetPage,
  sheetGeometry,
  type SheetOptions,
} from "./contactSheet";
export function ExportPanel({
  people,
  sections,
  tags,
}: {
  people: Portrait[];
  sections: Section[];
  tags: Tag[];
}) {
  const selection = useContext(SelectionContext)!,
    ws = useContext(WorkspaceContext)!;
  const [scope, setScope] = useState(selection.ids.size ? "selected" : "all"),
    [options, setOptions] = useState<SheetOptions>({
      paper: "a4",
      columns: 4,
      rows: 5,
      names: true,
      tags: false,
      quality: "standard",
      title: "Portrait contact sheet",
    }),
    [format, setFormat] = useState<"pdf" | "png">("pdf"),
    [originals, setOriginals] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [preview, setPreview] = useState<string | null>(null);
  const chosen = people.filter((p) =>
    scope === "selected"
      ? selection.ids.has(p.id)
      : scope === "shortlist"
        ? ws.data.shortlist.includes(p.id)
        : scope.startsWith("section:")
          ? p.sectionId === scope.slice(8)
          : scope.startsWith("tag:")
            ? p.tagIds?.includes(scope.slice(4))
            : true,
  );
  const geometry = sheetGeometry(options),
    total = Math.ceil(chosen.length / geometry.perPage);
  const set = (v: Partial<SheetOptions>) => {
    setOptions((o) => ({ ...o, ...v }));
    setPreview(null);
  };
  async function render(previewOnly: boolean) {
    const finished = beginWorkspaceTask();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (!chosen.length)
        throw new Error("Choose at least one portrait to export.");
      if (total > 100)
        throw new Error(
          "This selection needs more than 100 pages. Increase photos per page or choose a smaller selection.",
        );
      if (!previewOnly && format === "png" && total > 1)
        throw new Error(
          "PNG exports one page. Choose fewer portraits / more photos per page, or use multipage PDF.",
        );
      let path: string | null = null;
      if (!previewOnly) {
        path = await save({
          title: "Save contact sheet with a new filename",
          defaultPath: `ORGANISATION-contact-sheet.${format}`,
          filters: [
            {
              name: format === "pdf" ? "PDF contact sheet" : "PNG image",
              extensions: [format],
            },
          ],
        });
        if (!path) return;
      }
      const rows = await workspaceApi.photoSources(
          (previewOnly ? chosen.slice(0, geometry.perPage) : chosen).map(
            (p) => p.id,
          ),
          originals,
        ),
        sources = new Map(rows.map((r) => [r.id, r.path])),
        names = new Map(tags.map((t) => [t.id, t.name]));
      const pages: number[][] = [];
      let missing = 0,
        bytes = 0;
      for (let page = 0; page < (previewOnly ? 1 : total); page++) {
        setMessage(`Rendering page ${page + 1} / ${previewOnly ? 1 : total}…`);
        const rendered = await renderSheetPage(
          chosen.slice(page * geometry.perPage, (page + 1) * geometry.perPage),
          sources,
          names,
          options,
          page,
          total,
        );
        missing += rendered.missing;
        if (previewOnly) {
          setPreview(rendered.canvas.toDataURL("image/png"));
          break;
        }
        const encoded = await encodePage(rendered.canvas, format);
        bytes += encoded.length;
        if (bytes > 50 * 1024 * 1024)
          throw new Error(
            "This export exceeds 50 MB. Use standard quality or export a smaller selection.",
          );
        pages.push(encoded);
      }
      if (!previewOnly && path)
        await workspaceApi.exportSheet({
          path,
          format,
          paper: options.paper,
          pages,
        });
      setMessage(
        previewOnly
          ? `First-page preview ready.${missing ? ` ${missing} photos unavailable on this page.` : ""}`
          : `Saved ${total} ${total === 1 ? "page" : "pages"} to ${path}.${missing ? ` ${missing} unavailable photos were shown as placeholders.` : ""}`,
      );
    } catch (e) {
      setError(userMessage(e));
      setMessage("");
    } finally {
      finished();
      setBusy(false);
    }
  }
  return (
    <section aria-label="Contact sheet export">
      <h2>Export a contact sheet</h2>
      <p>
        Create a local PDF or PNG for printing and review. Exports preserve
        source images and require a new filename.
      </p>
      <fieldset disabled={busy}>
        <div className="tools-form-grid">
          <label>
            Portraits
            <select
              aria-label="Portraits"
              value={scope}
              onChange={(e) => {
                setScope(e.target.value);
                setPreview(null);
              }}
            >
              <option value="all">Entire catalogue</option>
              <option value="selected">Current selection</option>
              <option value="shortlist">Saved shortlist</option>
              {sections.map((s) => (
                <option value={`section:${s.id}`} key={s.id}>
                  {s.name} category
                </option>
              ))}
              {tags.map((t) => (
                <option value={`tag:${t.id}`} key={t.id}>
                  {t.name} collection
                </option>
              ))}
            </select>
          </label>
          <label>
            Format
            <select
              aria-label="Format"
              value={format}
              onChange={(e) => setFormat(e.target.value as typeof format)}
            >
              <option value="pdf">PDF — multiple pages</option>
              <option value="png">PNG — one page</option>
            </select>
          </label>
          <label>
            Paper
            <select
              aria-label="Paper"
              value={options.paper}
              onChange={(e) =>
                set({ paper: e.target.value as SheetOptions["paper"] })
              }
            >
              <option value="a4">A4</option>
              <option value="letter">US Letter</option>
            </select>
          </label>
          <label>
            Quality
            <select
              aria-label="Quality"
              value={options.quality}
              onChange={(e) =>
                set({ quality: e.target.value as SheetOptions["quality"] })
              }
            >
              <option value="standard">Standard — 150 dpi</option>
              <option value="high">High — 300 dpi</option>
            </select>
          </label>
          <label>
            Photos across
            <input
              type="number"
              min={2}
              max={10}
              value={options.columns}
              onChange={(e) =>
                set({
                  columns: Math.max(
                    2,
                    Math.min(10, Number(e.target.value) || 2),
                  ),
                })
              }
            />
          </label>
          <label>
            Rows per page
            <input
              type="number"
              min={2}
              max={12}
              value={options.rows}
              onChange={(e) =>
                set({
                  rows: Math.max(2, Math.min(12, Number(e.target.value) || 2)),
                })
              }
            />
          </label>
          <label>
            Title
            <input
              maxLength={100}
              value={options.title}
              onChange={(e) => set({ title: e.target.value })}
            />
          </label>
        </div>
        <div className="tools-checks">
          <label>
            <input
              type="checkbox"
              checked={options.names}
              onChange={(e) => set({ names: e.target.checked })}
            />
            Include names
          </label>
          <label>
            <input
              type="checkbox"
              checked={options.tags}
              onChange={(e) => set({ tags: e.target.checked })}
            />
            Include collections
          </label>
          <label>
            <input
              type="checkbox"
              checked={originals}
              onChange={(e) => {
                setOriginals(e.target.checked);
                setPreview(null);
              }}
            />
            Use stored original-resolution photos when available
          </label>
        </div>
        <p>
          {chosen.length} portraits · {geometry.perPage} per page · {total}{" "}
          {total === 1 ? "page" : "pages"}
        </p>
        <div className="tools-actions">
          <button disabled={!chosen.length} onClick={() => void render(true)}>
            Preview first page
          </button>
          <button
            className="primary"
            disabled={!chosen.length}
            onClick={() => void render(false)}
          >
            Export {format.toUpperCase()}…
          </button>
        </div>
      </fieldset>
      {busy && <p role="status">{message}</p>}
      {!busy && message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {preview && (
        <img
          className="tools-sheet-preview"
          src={preview}
          alt="First page contact sheet preview"
        />
      )}
    </section>
  );
}
