import { useState } from "react";
import { Modal } from "../../components/Modal";
import { basicPresets, type Tag, type ThemePreset } from "../tags/types";
import type { ThemePage, ThemePageInput } from "./types";

type Role = "" | "show" | "hide";

export function ThemePageEditor({
  page,
  tags,
  presets,
  onSave,
  onDelete,
  onClose,
}: {
  page: ThemePage | null;
  tags: Tag[];
  presets: ThemePreset[];
  onSave: (input: ThemePageInput) => Promise<boolean>;
  onDelete?: (id: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [name, setName] = useState(page?.name ?? "");
  const [matchMode, setMatchMode] = useState<ThemePage["matchMode"]>(
    page?.matchMode ?? "any",
  );
  const [themeId, setThemeId] = useState(page?.themeId ?? "");
  const [roles, setRoles] = useState<Record<string, Role>>(() => ({
    ...Object.fromEntries((page?.showTagIds ?? []).map((id) => [id, "show"])),
    ...Object.fromEntries((page?.hideTagIds ?? []).map((id) => [id, "hide"])),
  }));
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Keep the saved order for tags already on the page, then add new ones in list order.
  const ordered = (role: Role) => {
    const saved =
      role === "show" ? (page?.showTagIds ?? []) : (page?.hideTagIds ?? []);
    const kept = saved.filter((id) => roles[id] === role);
    const added = tags
      .map((t) => t.id)
      .filter((id) => roles[id] === role && !kept.includes(id));
    return [...kept, ...added];
  };
  const showTagIds = ordered("show");
  const hideTagIds = ordered("hide");
  const canSave = !!name.trim() && showTagIds.length > 0 && !busy;
  const visibleTags = tags.filter((t) =>
    t.name.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  async function save() {
    if (!canSave) return;
    setBusy(true);
    try {
      const saved = await onSave({
        id: page?.id ?? null,
        name: name.trim(),
        matchMode,
        themeId: themeId || null,
        showTagIds,
        hideTagIds,
      });
      if (saved) onClose();
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!page || !onDelete || busy) return;
    setBusy(true);
    try {
      if (await onDelete(page.id)) onClose();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={page ? "Theme Page settings" : "New Theme Page"}
      className="theme-page-editor"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <p className="theme-page-note">
          A Theme Page only shows people with the tags you choose. Nobody is
          moved, and deleting the page never changes people or tags.
        </p>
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
        <fieldset className="theme-page-match" disabled={busy}>
          <legend>People need</legend>
          <label>
            <input
              type="radio"
              name="theme-page-match"
              checked={matchMode === "any"}
              onChange={() => setMatchMode("any")}
            />
            Any shown tag
          </label>
          <label>
            <input
              type="radio"
              name="theme-page-match"
              checked={matchMode === "all"}
              onChange={() => setMatchMode("all")}
            />
            All shown tags
          </label>
        </fieldset>
        <fieldset className="theme-page-tags" disabled={busy}>
          <legend>
            Tags · {showTagIds.length} shown
            {hideTagIds.length ? ` · ${hideTagIds.length} hidden` : ""}
          </legend>
          {tags.length ? (
            <>
              <input
                type="search"
                aria-label="Find tags"
                placeholder="Find tags…"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              />
              <ul>
                {visibleTags.map((tag) => (
                  <li key={tag.id} data-role={roles[tag.id] || undefined}>
                    <span>{tag.name}</span>
                    <select
                      aria-label={`Use of tag ${tag.name}`}
                      value={roles[tag.id] ?? ""}
                      onChange={(event) =>
                        setRoles({
                          ...roles,
                          [tag.id]: event.target.value as Role,
                        })
                      }
                    >
                      <option value="">Not used</option>
                      <option value="show">Show people</option>
                      <option value="hide">Hide people</option>
                    </select>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>Create tags in Collections first, then choose them here.</p>
          )}
        </fieldset>
        <label>
          Theme
          <select
            value={themeId}
            disabled={busy}
            onChange={(event) => setThemeId(event.target.value)}
          >
            <option value="">Same as the first shown tag</option>
            {basicPresets.map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
            {presets.map((preset) => (
              <option key={preset.id} value={preset.id}>
                {preset.name}
              </option>
            ))}
          </select>
        </label>
        {page && onDelete && (
          <div className="catalogue-page-delete" role="group">
            {confirmDelete && (
              <p role="alert">
                Delete the Theme Page “{page.name}”? People and tags stay as
                they are. Ctrl+Z undoes this.
              </p>
            )}
            <button
              type="button"
              className="v2-danger"
              disabled={busy}
              onClick={() =>
                confirmDelete ? void remove() : setConfirmDelete(true)
              }
            >
              {confirmDelete ? "Confirm delete" : "Delete Theme Page"}
            </button>
          </div>
        )}
        <div className="dialog-footer">
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={!canSave}>
            {page ? "Save Theme Page" : "Create Theme Page"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
