import { useContext, useState } from "react";
import type { Portrait, Section } from "../../types/domain";
import type { Tag } from "../tags/types";
import { WorkspaceContext } from "./WorkspaceContext";
import { SelectionContext } from "./useSelection";
import { ConfirmAction, Pages, Picture } from "./common";
import { BulkPanel } from "./BulkPanel";
import { FiltersPanel } from "./FiltersPanel";
import { FolderHealthPanel } from "./FolderHealthPanel";
import { DuplicatesPanel } from "./DuplicatesPanel";
import { VisualSearchPanel } from "./VisualSearchPanel";
import { ComparePanel } from "./ComparePanel";
import { ExportPanel } from "./ExportPanel";
import type {
  Filters,
  SavedView,
  ToolTab,
  ViewState,
  CustomField,
} from "./types";
import "./workspace.css";
const tabs: { id: ToolTab; name: string }[] = [
  { id: "history", name: "Undo history" },
  { id: "trash", name: "Recently Deleted" },
  { id: "bulk", name: "Bulk edit" },
  { id: "filters", name: "Filters" },
  { id: "links", name: "Folder links" },
  { id: "duplicates", name: "Duplicates" },
  { id: "visual", name: "Visual search" },
  { id: "views", name: "Saved views" },
  { id: "compare", name: "Compare / shortlist" },
  { id: "fields", name: "Custom fields" },
  { id: "export", name: "Contact sheets" },
];
interface Props {
  tab: ToolTab;
  onTab: (tab: ToolTab) => void;
  people: Portrait[];
  sections: Section[];
  tags: Tag[];
  filters: Filters;
  onFilters: (f: Filters) => void;
  query: string;
  onQuery: (q: string) => void;
  matchCount: number;
  getView: () => ViewState;
  onApplyView: (view: SavedView) => void;
  onBack: () => void;
  onRefresh: () => Promise<unknown>;
}
export function WorkspacePage(p: Props) {
  const ws = useContext(WorkspaceContext)!,
    selection = useContext(SelectionContext)!;
  const [saveKind, setSaveKind] = useState<"view" | "filter">("view");
  return (
    <div className="workspace-page">
      <header className="workspace-header">
        <button onClick={p.onBack}>← Portraits</button>
        <span>ORGANISATION</span>
        <div className="tools-actions">
          <button
            disabled={ws.busy || !ws.data.history.some((h) => h.applied)}
            onClick={() => void ws.run({ kind: "undo" })}
            title="Ctrl+Z"
          >
            Undo
          </button>
          <button
            disabled={ws.busy || !ws.data.history.some((h) => !h.applied)}
            onClick={() => void ws.run({ kind: "redo" })}
            title="Ctrl+Y / Ctrl+Shift+Z"
          >
            Redo
          </button>
        </div>
      </header>
      <div className="workspace-title">
        <h1>Catalogue tools</h1>
        <p>
          {p.people.length} portraits · {selection.ids.size} selected ·{" "}
          {ws.data.shortlist.length} shortlisted
        </p>
      </div>
      <nav
        className="workspace-tabs"
        role="tablist"
        aria-label="Catalogue tool sections"
        onKeyDown={(e) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key))
            return;
          e.preventDefault();
          const index = tabs.findIndex((t) => t.id === p.tab);
          const next =
            e.key === "Home"
              ? 0
              : e.key === "End"
                ? tabs.length - 1
                : (index + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) %
                  tabs.length;
          p.onTab(tabs[next].id);
          requestAnimationFrame(() =>
            document.getElementById(`tool-tab-${tabs[next].id}`)?.focus(),
          );
        }}
      >
        {tabs.map((t) => (
          <button
            id={`tool-tab-${t.id}`}
            role="tab"
            aria-selected={t.id === p.tab}
            aria-controls="workspace-panel"
            tabIndex={t.id === p.tab ? 0 : -1}
            key={t.id}
            onClick={() => p.onTab(t.id)}
          >
            {t.name}
            {t.id === "trash" ? ` (${ws.data.trash.length})` : ""}
          </button>
        ))}
      </nav>
      <main
        id="workspace-panel"
        className="workspace-panel"
        role="tabpanel"
        aria-labelledby={`tool-tab-${p.tab}`}
      >
        {p.tab === "history" && <HistoryPanel />}
        {p.tab === "trash" && <TrashPanel sections={p.sections} />}
        {p.tab === "bulk" && (
          <BulkPanel
            people={p.people}
            sections={p.sections}
            tags={p.tags}
            onRoster={p.onBack}
          />
        )}
        {p.tab === "filters" && (
          <FiltersPanel
            value={p.filters}
            onChange={p.onFilters}
            query={p.query}
            onQuery={p.onQuery}
            tags={p.tags}
            data={ws.data}
            count={p.matchCount}
            onShow={p.onBack}
            onSave={() => {
              setSaveKind("filter");
              p.onTab("views");
            }}
          />
        )}
        {p.tab === "links" && (
          <FolderHealthPanel people={p.people} onRefresh={p.onRefresh} />
        )}
        {p.tab === "duplicates" && (
          <DuplicatesPanel
            people={p.people}
            onCompare={() => p.onTab("compare")}
          />
        )}
        {p.tab === "visual" && (
          <VisualSearchPanel
            people={p.people}
            onCompare={() => p.onTab("compare")}
          />
        )}
        {p.tab === "views" && (
          <ViewsPanel
            initialKind={saveKind}
            getView={p.getView}
            onApply={p.onApplyView}
          />
        )}
        {p.tab === "compare" && (
          <ComparePanel people={p.people} onSelect={() => p.onTab("bulk")} />
        )}
        {p.tab === "fields" && <FieldsPanel />}
        {p.tab === "export" && (
          <ExportPanel people={p.people} sections={p.sections} tags={p.tags} />
        )}
      </main>
    </div>
  );
}
function HistoryPanel() {
  const ws = useContext(WorkspaceContext)!;
  return (
    <section aria-label="Undo history">
      <h2>Undo history</h2>
      <p>
        Ctrl+Z undoes the most recent catalogue change. Ctrl+Y or Ctrl+Shift+Z
        redoes it. Up to 100 operations are kept for 30 days, including across
        restarts. Text fields keep their normal text undo.
      </p>
      <p>
        A new edit after undo starts a new branch and clears Redo. Permanent
        deletion clears this history.
      </p>
      <div className="tools-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Change</th>
              <th>Status</th>
              <th>Recorded (UTC)</th>
            </tr>
          </thead>
          <tbody>
            {ws.data.history.map((h) => (
              <tr key={h.id}>
                <td>{h.label}</td>
                <td>{h.applied ? "Applied" : "Ready to redo"}</td>
                <td>{h.createdAt}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!ws.data.history.length && (
          <p>Your next catalogue edit will appear here.</p>
        )}
      </div>
    </section>
  );
}
function TrashPanel({ sections }: { sections: Section[] }) {
  const ws = useContext(WorkspaceContext)!;
  const [query, setQuery] = useState(""),
    [page, setPage] = useState(0),
    [destination, setDestination] = useState(""),
    [purging, setPurging] = useState<string | null>(null);
  const shown = ws.data.trash.filter((p) =>
      p.displayName.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
    ),
    current = Math.min(page, Math.max(0, Math.ceil(shown.length / 100) - 1));
  return (
    <section aria-label="Recently Deleted">
      <h2>Recently Deleted</h2>
      <p>
        Restore portraits, their photo/crop, collections, custom fields and
        folder link within 30 days. Deleting or restoring a card never changes
        its linked folder.
      </p>
      <div className="tools-form-grid">
        <label>
          Find deleted portrait
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
        </label>
        <label>
          Restore destination
          <select
            aria-label="Restore destination"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
          >
            <option value="">Original category, or first available</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="tools-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Portrait</th>
              <th>Deleted (UTC)</th>
              <th>Available until (UTC)</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {shown.slice(current * 100, current * 100 + 100).map((p) => (
              <tr key={p.id}>
                <td>
                  <span className="tools-person-row">
                    <Picture path={p.thumbnailPath} name={p.displayName} />
                    {p.displayName}
                  </span>
                </td>
                <td>{p.deletedAt}</td>
                <td>{p.expiresAt}</td>
                <td>
                  <div className="tools-actions">
                    <button
                      disabled={ws.busy || !sections.length}
                      onClick={() =>
                        void ws.run({
                          kind: "restore",
                          id: p.id,
                          destination:
                            destination ||
                            (sections.some((s) => s.id === p.sectionId)
                              ? p.sectionId
                              : sections[0]?.id),
                        })
                      }
                    >
                      Restore
                    </button>
                    <button
                      className="danger"
                      disabled={ws.busy}
                      onClick={() => setPurging(p.id)}
                    >
                      Delete permanently
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && <p>No deleted portraits match.</p>}
      </div>
      <Pages page={current} total={shown.length} onPage={setPage} />
      {purging && (
        <ConfirmAction
          title="Permanently remove this recovery item?"
          deleteProtection
          danger
          busy={ws.busy}
          onClose={() => setPurging(null)}
          onConfirm={() => ws.run({ kind: "purge", id: purging })}
        >
          <p>
            <strong>
              {ws.data.trash.find((p) => p.id === purging)?.displayName}
            </strong>{" "}
            will no longer be available in Recently Deleted. This also clears
            the catalogue's Undo / Redo history. Existing backups remain
            available.
          </p>
          <p>Linked folders and original source files are untouched.</p>
        </ConfirmAction>
      )}
    </section>
  );
}
function ViewsPanel({
  initialKind,
  getView,
  onApply,
}: {
  initialKind: "view" | "filter";
  getView: () => ViewState;
  onApply: (v: SavedView) => void;
}) {
  const ws = useContext(WorkspaceContext)!;
  const [name, setName] = useState(""),
    [kind, setKind] = useState(initialKind),
    [deleting, setDeleting] = useState<SavedView | null>(null);
  return (
    <section aria-label="Saved canvas views and filters">
      <h2>Saved views and filters</h2>
      <p>
        A view remembers the category or collection, search, filters, zoom and
        position captured before opening tools. A saved filter restores search
        and filters while keeping your current view.
      </p>
      <form
        className="tools-actions"
        onSubmit={(e) => {
          e.preventDefault();
          void ws
            .run({
              kind: "saveView",
              id: null,
              name,
              viewType: kind,
              value: getView(),
            })
            .then((ok) => {
              if (ok) setName("");
            });
        }}
      >
        <label>
          Name
          <input
            maxLength={80}
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Save as
          <select
            aria-label="Save as"
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
          >
            <option value="view">Canvas view</option>
            <option value="filter">Search / filter combination</option>
          </select>
        </label>
        <button
          className="primary"
          disabled={ws.busy || !name.trim()}
          type="submit"
        >
          Save current {kind}
        </button>
      </form>
      <div className="tools-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {ws.data.views.map((v) => (
              <tr key={v.id}>
                <td>{v.name}</td>
                <td>
                  {v.kind === "view" ? "Canvas view" : "Search / filters"}
                </td>
                <td>
                  <div className="tools-actions">
                    <button disabled={ws.busy} onClick={() => onApply(v)}>
                      Open
                    </button>
                    <button
                      disabled={ws.busy}
                      onClick={() =>
                        void ws.run({
                          kind: "saveView",
                          id: v.id,
                          name: v.name,
                          viewType: v.kind,
                          value: getView(),
                        })
                      }
                    >
                      Replace with current
                    </button>
                    <button
                      className="danger"
                      disabled={ws.busy}
                      onClick={() => setDeleting(v)}
                    >
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!ws.data.views.length && <p>No saved views or filters yet.</p>}
      </div>
      {deleting && (
        <ConfirmAction
          title="Delete saved view?"
          deleteProtection
          busy={ws.busy}
          onClose={() => setDeleting(null)}
          onConfirm={() => ws.run({ kind: "deleteView", id: deleting.id })}
        >
          <p>
            Remove “{deleting.name}” from saved views. Portraits are unaffected.
          </p>
        </ConfirmAction>
      )}
    </section>
  );
}
function FieldsPanel() {
  const ws = useContext(WorkspaceContext)!;
  const [editing, setEditing] = useState<CustomField | null>(null),
    [name, setName] = useState(""),
    [kind, setKind] = useState<CustomField["kind"]>("text"),
    [deleting, setDeleting] = useState<CustomField | null>(null);
  return (
    <section aria-label="Custom field definitions">
      <h2>Custom profile fields</h2>
      <p>
        Add fields such as Status, Project, Role, Reference number or Date.
        Values are editable in each portrait profile and Bulk edit, searchable
        from the roster, and available in Filters.
      </p>
      <form
        className="tools-actions"
        onSubmit={(e) => {
          e.preventDefault();
          void ws
            .run({
              kind: "saveField",
              id: editing?.id ?? null,
              name,
              fieldType: kind,
            })
            .then((ok) => {
              if (ok) {
                setEditing(null);
                setName("");
                setKind("text");
              }
            });
        }}
      >
        <label>
          Field name
          <input
            required
            maxLength={50}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Type
          <select
            aria-label="Type"
            disabled={!!editing}
            value={kind}
            onChange={(e) => setKind(e.target.value as typeof kind)}
          >
            <option value="text">Text</option>
            <option value="date">Date</option>
            <option value="number">Number</option>
          </select>
        </label>
        <button
          className="primary"
          disabled={ws.busy || !name.trim()}
          type="submit"
        >
          {editing ? "Save field name" : "Add field"}
        </button>
        {editing && (
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setName("");
              setKind("text");
            }}
          >
            Cancel editing
          </button>
        )}
      </form>
      <div className="tools-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Field</th>
              <th>Type</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {ws.data.fields.map((f) => (
              <tr key={f.id}>
                <td>{f.name}</td>
                <td>{f.kind}</td>
                <td>
                  <button
                    disabled={ws.busy}
                    onClick={() => {
                      setEditing(f);
                      setName(f.name);
                      setKind(f.kind);
                    }}
                  >
                    Rename
                  </button>
                  <button
                    className="danger"
                    disabled={ws.busy}
                    onClick={() => setDeleting(f)}
                  >
                    Remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {deleting && (
        <ConfirmAction
          title="Remove this custom field?"
          deleteProtection
          busy={ws.busy}
          onClose={() => setDeleting(null)}
          onConfirm={() => ws.run({ kind: "deleteField", id: deleting.id })}
        >
          <p>
            Remove “{deleting.name}” and its values from active profiles. Undo
            restores the field and its values.
          </p>
        </ConfirmAction>
      )}
    </section>
  );
}
