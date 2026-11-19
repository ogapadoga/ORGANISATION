import { useState } from "react";
import type { CataloguePageInfo } from "../services/catalogue";
import { Modal } from "./Modal";
import { Icon } from "./Icon";

export function CataloguePageTabs({
  pages,
  active,
  onSwitch,
  onCreate,
}: {
  pages: CataloguePageInfo[];
  active: string;
  onSwitch: (id: string) => Promise<void>;
  onCreate: (name: string) => Promise<boolean>;
}) {
  const [adding, setAdding] = useState(false);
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
  async function create() {
    if (busy || !name.trim()) return;
    setBusy(true);
    try {
      if (await onCreate(name.trim())) setAdding(false);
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
            setAdding(true);
          }}
        >
          <Icon name="plus" size={16} />
          New page
        </button>
      </nav>
      {adding && (
        <Modal
          title="New catalogue page"
          onClose={() => {
            if (!busy) setAdding(false);
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void create();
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
            <div className="dialog-footer">
              <button
                type="button"
                disabled={busy}
                onClick={() => setAdding(false)}
              >
                Cancel
              </button>
              <button type="submit" disabled={busy || !name.trim()}>
                Create page
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
