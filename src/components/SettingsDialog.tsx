import { userMessage } from "../services/errors";
import { useState } from "react";
import type { Section } from "../types/domain";
import { sectionPage } from "../state/cataloguePages";
import { defaultSections } from "../services/fixtures";
import { catalogue } from "../services/catalogue";
import { BuildDiagnostics } from "./BuildDiagnostics";
import { Modal } from "./Modal";
export function SettingsDialog({
  sections,
  showFolder,
  onClose,
  onSaved,
  boardsName,
  onCustomise,
}: {
  sections: Section[];
  showFolder: boolean;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
  boardsName?: string;
  onCustomise?: () => void;
}) {
  const [draft, setDraft] = useState(sections);
  const [pageName, setPageName] = useState(boardsName ?? "Boards");
  const [show, setShow] = useState(showFolder);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [committed, setCommitted] = useState(false);
  const pageId = sectionPage(sections[0]?.id ?? "blush");
  const missing = defaultSections
    .map((slot) =>
      pageId === "main" ? slot : { ...slot, id: pageId + "--" + slot.id },
    )
    .filter((slot) => !draft.some((s) => s.id === slot.id));
  const restored = draft.filter(
    (s) => !sections.some((existing) => existing.id === s.id),
  );
  async function save() {
    setBusy(true);
    try {
      if (!committed) {
        if (boardsName !== undefined)
          await catalogue.settings({ boards_name: pageName.trim() });
        else if (restored.length)
          await catalogue.settings(
            { show_folder_action: show },
            draft,
            restored.map((s) => s.id),
          );
        else await catalogue.settings({ show_folder_action: show }, draft);
        setCommitted(true);
      }
      await onSaved();
      onClose();
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title="Catalogue settings"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {boardsName !== undefined ? (
          <label>
            Category name
            <input
              required
              maxLength={40}
              disabled={busy || committed}
              value={pageName}
              onChange={(e) => setPageName(e.target.value)}
            />
          </label>
        ) : (
          <>
            <p className="muted">Your categories, made your own.</p>
            {draft.map((s) => (
              <div className="section-edit" key={s.id}>
                <label>
                  Section {s.position + 1}
                  <input
                    required
                    maxLength={40}
                    disabled={busy || committed}
                    value={s.name}
                    onChange={(e) =>
                      setDraft(
                        draft.map((x) =>
                          x.id === s.id ? { ...x, name: e.target.value } : x,
                        ),
                      )
                    }
                  />
                </label>
                {restored.some((slot) => slot.id === s.id) && (
                  <label>
                    Column colour
                    <input
                      disabled={busy || committed}
                      type="color"
                      aria-label={`Colour for section ${s.position + 1}`}
                      value={s.color}
                      onChange={(e) =>
                        setDraft(
                          draft.map((x) =>
                            x.id === s.id ? { ...x, color: e.target.value } : x,
                          ),
                        )
                      }
                    />
                  </label>
                )}
              </div>
            ))}
            {missing.map((slot) => (
              <button
                type="button"
                disabled={busy || committed}
                key={slot.id}
                onClick={() =>
                  setDraft(
                    [...draft, { ...slot }].sort(
                      (a, b) => a.position - b.position,
                    ),
                  )
                }
              >
                Restore empty column {slot.position + 1}
              </button>
            ))}
            {onCustomise && (
              <button
                type="button"
                disabled={busy || committed}
                onClick={onCustomise}
              >
                Open Appearance
              </button>
            )}
            <label className="checkbox">
              <input
                type="checkbox"
                disabled={busy || committed}
                checked={show}
                onChange={(e) => setShow(e.target.checked)}
              />
              Show folder actions on portraits
            </label>
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-footer">
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {committed ? "Retry refresh" : "Save settings"}
          </button>
        </div>
      </form>
      <BuildDiagnostics />
    </Modal>
  );
}
