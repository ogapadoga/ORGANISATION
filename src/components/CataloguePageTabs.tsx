import { useState } from "react";
import { defaultSections } from "../services/fixtures";
import type {
  CataloguePageInfo,
  NewCatalogueColumn,
} from "../services/catalogue";
import { Modal } from "./Modal";
import { Icon } from "./Icon";
import type { ThemePage } from "../features/theme-pages/types";

export function CataloguePageTabs({
  pages,
  active,
  activePortraitCount = 0,
  onSwitch,
  onCreate,
  onRename,
  onDelete,
  onAddColumn,
  themePages,
  activeTheme = null,
  onOpenTheme,
  onNewTheme,
}: {
  pages: CataloguePageInfo[];
  active: string;
  activePortraitCount?: number;
  onSwitch: (id: string) => Promise<void>;
  onCreate: (name: string, columns: NewCatalogueColumn[]) => Promise<boolean>;
  onRename?: (id: string, name: string) => Promise<boolean>;
  onDelete?: (id: string) => Promise<boolean>;
  onAddColumn: (column: NewCatalogueColumn) => Promise<boolean>;
  /** Saved tag filters shown as their own group after the catalogue pages. */
  themePages?: ThemePage[];
  activeTheme?: string | null;
  onOpenTheme?: (id: string) => void;
  onNewTheme?: () => void;
}) {
  const [adding, setAdding] = useState<"page" | "column" | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [columns, setColumns] = useState<
    (NewCatalogueColumn & { key: string })[]
  >([]);
  function draftColumn(index = 0) {
    return {
      key: crypto.randomUUID(),
      name: "",
      color: defaultSections[index % defaultSections.length].color,
    };
  }
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const activePage = pages.find((page) => page.id === active);
  const canDelete = active !== "main" && activePortraitCount === 0;
  async function switchPage(id: string) {
    if (busy || (id === active && !activeTheme)) return;
    setBusy(true);
    try {
      await onSwitch(id);
    } catch {
      /* The settings writer reports failures and retains pending changes. */
    } finally {
      setBusy(false);
    }
  }
  const canSave =
    !!columns.length &&
    (adding !== "page" || !!name.trim()) &&
    columns.every((column) => column.name.trim());
  async function create() {
    if (busy || !canSave) return;
    setBusy(true);
    try {
      const payload = columns.map(({ name, color, starterSlot }) => ({
        name: name.trim(),
        color,
        starterSlot,
      }));
      const saved =
        adding === "page"
          ? await onCreate(name.trim(), payload)
          : await onAddColumn(payload[0]);
      if (saved) setAdding(null);
    } finally {
      setBusy(false);
    }
  }
  async function rename() {
    if (busy || !onRename || !name.trim()) return;
    setBusy(true);
    try {
      if (await onRename(active, name.trim())) setEditing(false);
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (busy || !onDelete || !canDelete) return;
    setBusy(true);
    try {
      if (await onDelete(active)) setEditing(false);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <nav
        className="catalogue-page-tabs collection-tabs"
        aria-label="Catalogue pages"
      >
        {pages.map((page) => (
          <button
            key={page.id}
            type="button"
            disabled={busy}
            aria-current={
              page.id === active && !activeTheme ? "page" : undefined
            }
            onClick={() => void switchPage(page.id)}
          >
            {page.name}
          </button>
        ))}
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setName("");
            setColumns(
              defaultSections.map(({ id, name, color }) => ({
                key: id,
                name,
                color,
                starterSlot: id,
              })),
            );
            setAdding("page");
          }}
        >
          <Icon name="plus" size={16} />
          New page
        </button>
        {!activeTheme && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setColumns([draftColumn()]);
              setAdding("column");
            }}
          >
            <Icon name="plus" size={16} />
            Add colour column
          </button>
        )}
        {onRename && activePage && !activeTheme && (
          <button
            type="button"
            disabled={busy}
            title={`Rename or delete “${activePage.name}”`}
            onClick={() => {
              setName(activePage.name);
              setConfirmDelete(false);
              setEditing(true);
            }}
          >
            <Icon name="settings" size={16} />
            Page settings
          </button>
        )}
        {onOpenTheme && (
          <span
            className="catalogue-theme-group"
            role="group"
            aria-label="Theme Pages"
          >
            <span>THEME PAGES</span>
            {themePages?.map((page) => (
              <button
                key={page.id}
                type="button"
                className="catalogue-theme-tab"
                disabled={busy}
                aria-current={page.id === activeTheme ? "page" : undefined}
                title="Theme Page · shows people by tag"
                onClick={() => onOpenTheme(page.id)}
              >
                {page.name}
              </button>
            ))}
            {onNewTheme && (
              <button type="button" disabled={busy} onClick={onNewTheme}>
                <Icon name="plus" size={16} />
                Theme Page
              </button>
            )}
          </span>
        )}
      </nav>
      {editing && activePage && (
        <Modal
          title="Page settings"
          onClose={() => {
            if (!busy) setEditing(false);
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void rename();
            }}
          >
            <label>
              Page name
              <input
                data-autofocus
                required
                maxLength={60}
                value={name}
                disabled={busy}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            {onDelete && active !== "main" && (
              <div className="catalogue-page-delete" role="group">
                {activePortraitCount > 0 ? (
                  <p>
                    To delete this page, first move or delete its{" "}
                    {activePortraitCount}{" "}
                    {activePortraitCount === 1 ? "portrait" : "portraits"}.
                  </p>
                ) : confirmDelete ? (
                  <p role="alert">
                    Delete “{activePage.name}” and its empty colour columns?
                    Ctrl+Z undoes this.
                  </p>
                ) : null}
                {confirmDelete && canDelete ? (
                  <button
                    type="button"
                    className="v2-danger"
                    disabled={busy}
                    onClick={() => void remove()}
                  >
                    Confirm delete
                  </button>
                ) : (
                  <button
                    type="button"
                    className="v2-danger"
                    disabled={busy || !canDelete}
                    onClick={() => setConfirmDelete(true)}
                  >
                    Delete page
                  </button>
                )}
              </div>
            )}
            <div className="dialog-footer">
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditing(false)}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  busy || !name.trim() || name.trim() === activePage.name
                }
              >
                Save name
              </button>
            </div>
          </form>
        </Modal>
      )}
      {adding && (
        <Modal
          title={adding === "page" ? "New catalogue page" : "Add colour column"}
          onClose={() => {
            if (!busy) setAdding(null);
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void create();
            }}
          >
            {adding === "page" && (
              <label>
                Page name
                <input
                  data-autofocus
                  required
                  maxLength={60}
                  value={name}
                  disabled={busy}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
            )}
            <fieldset className="catalogue-column-fields" disabled={busy}>
              <legend>Colour columns</legend>
              {columns.map((column, index) => (
                <div className="section-edit" key={column.key}>
                  <label>
                    {adding === "page"
                      ? `Column ${index + 1} name`
                      : "Column name"}
                    <input
                      required
                      maxLength={40}
                      value={column.name}
                      onChange={(event) =>
                        setColumns(
                          columns.map((current) =>
                            current.key === column.key
                              ? { ...current, name: event.target.value }
                              : current,
                          ),
                        )
                      }
                    />
                  </label>
                  <label>
                    Colour
                    <input
                      type="color"
                      aria-label={`Colour for column ${index + 1}`}
                      value={column.color}
                      onChange={(event) =>
                        setColumns(
                          columns.map((current) =>
                            current.key === column.key
                              ? { ...current, color: event.target.value }
                              : current,
                          ),
                        )
                      }
                    />
                  </label>
                  {adding === "page" && (
                    <button
                      type="button"
                      aria-label={`Remove column ${index + 1}`}
                      disabled={columns.length <= 1}
                      onClick={() =>
                        setColumns(
                          columns.filter(
                            (current) => current.key !== column.key,
                          ),
                        )
                      }
                    >
                      Remove
                    </button>
                  )}
                </div>
              ))}
              {adding === "page" && (
                <button
                  type="button"
                  onClick={() =>
                    setColumns([...columns, draftColumn(columns.length)])
                  }
                >
                  + Add colour column
                </button>
              )}
            </fieldset>
            <div className="dialog-footer">
              <button
                type="button"
                disabled={busy}
                onClick={() => setAdding(null)}
              >
                Cancel
              </button>
              <button type="submit" disabled={busy || !canSave}>
                {adding === "page" ? "Create page" : "Add column"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
