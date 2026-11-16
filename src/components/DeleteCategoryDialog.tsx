import { userMessage } from "../services/errors";
import { useState } from "react";
import type { Section } from "../types/domain";
import { ProtectedDeleteModal as Modal } from "./ProtectedDeleteModal";

export function DeleteCategoryDialog({
  section,
  sections,
  count,
  onDelete,
  onClose,
}: {
  section: Section;
  sections: Section[];
  count: number;
  onDelete: (destination: string | null) => Promise<void>;
  onClose: () => void;
}) {
  const [destination, setDestination] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const available = sections.filter((other) => other.id !== section.id);
  async function remove() {
    if (count > 0 && !destination) {
      setError("Choose a category to receive the portraits.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onDelete(count ? destination : null);
      onClose();
    } catch (error) {
      setError(userMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title="Delete category?"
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
        {count > 0 ? (
          <>
            <p>
              This category contains {count} portrait{count === 1 ? "" : "s"}.
              Choose where to move them before deleting the category.
            </p>
            <label>
              Move portraits to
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
                  Choose a category…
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
          <p>This category is empty. Its tab and column will be removed.</p>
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
              busy || available.length === 0 || (count > 0 && !destination)
            }
          >
            {busy ? "Deleting…" : "Delete category"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
