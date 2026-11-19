import { useState } from "react";
import { defaultSections } from "../services/fixtures";
import type {
  CataloguePageInfo,
  NewCatalogueColumn,
} from "../services/catalogue";
import { Modal } from "./Modal";
import { Icon } from "./Icon";

export function CataloguePageTabs({
  pages,
  active,
  onSwitch,
  onCreate,
  onAddColumn,
}: {
  pages: CataloguePageInfo[];
  active: string;
  onSwitch: (id: string) => Promise<void>;
  onCreate: (name: string, columns: NewCatalogueColumn[]) => Promise<boolean>;
  onAddColumn: (column: NewCatalogueColumn) => Promise<boolean>;
}) {
  const [adding, setAdding] = useState<"page" | "column" | null>(null);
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
  async function switchPage(id: string) {
    if (busy || id === active) return;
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
            aria-current={page.id === active ? "page" : undefined}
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
      </nav>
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
