import { userMessage } from "../services/errors";
import { useState } from "react";
import type { Section } from "../types/domain";
import { ProtectedDeleteModal as Modal } from "./ProtectedDeleteModal";

export function DeleteCategoryDialog({
  section,
  sections,
  count,
  hasIntakes = false,
  onDelete,
  onClose,
}: {
  section: Section;
  sections: Section[];
  count: number;
  hasIntakes?: boolean;
  onDelete: (destination: string | null) => Promise<void>;
  onClose: () => void;
}) {
  const [destination, setDestination] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const available = sections.filter((other) => other.id !== section.id);
  const needsDestination = count > 0 || hasIntakes;
  async function remove() {
    if (needsDestination && !destination) {
      setError("Choose a destination column.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onDelete(needsDestination ? destination : null);
      onClose();
    } catch (error) {
      setError(userMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title="Delete column?"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) void remove();
        }}
      >
        <p className="delete-name">{section.name}</p>
        {needsDestination ? (
          <>
            {count > 0 && (
              <p>
                This column contains {count} portrait{count === 1 ? "" : "s"}.
                Choose where to move them before deleting the column.
              </p>
            )}
            {hasIntakes && (
              <p>
                Saved Studio import inboxes will use the destination column.
              </p>
            )}
            <label>
              {hasIntakes ? "Destination column" : "Move portraits to"}
              <select
                required
                value={destination}
                disabled={busy}
                onChange={(event) => {
                  setDestination(event.target.value);
                  setError("");
                }}
              >
                <option value="" disabled>
                  Choose a column…
                </option>
                {available.map((other) => (
                  <option key={other.id} value={other.id}>
                    {other.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <p>This column is empty.</p>
        )}
        <p className="muted">
          Portraits, photos, collections and linked folders are kept. No files
          will be deleted.
        </p>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="dialog-footer">
          <button
            type="button"
            disabled={busy}
            autoFocus
            data-autofocus
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="primary danger"
            disabled={
              busy ||
              available.length === 0 ||
              (needsDestination && !destination)
            }
          >
            {busy ? "Deleting…" : "Delete column"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
