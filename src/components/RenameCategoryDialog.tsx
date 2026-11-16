import { userMessage } from "../services/errors";
import { useEffect, useRef, useState } from "react";
import { Modal } from "./Modal";

export function RenameCategoryDialog({
  name,
  onSave,
  onClose,
}: {
  name: string;
  onSave: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  async function save() {
    const value = draft.trim();
    if (!value || Array.from(value).length > 40) {
      setError("Use a category name with 1–40 characters.");
      input.current?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onSave(value);
      onClose();
    } catch (error) {
      setError(userMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title="Rename category"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) void save();
        }}
      >
        <label>
          Category name
          <input
            ref={input}
            value={draft}
            maxLength={40}
            disabled={busy}
            onChange={(event) => {
              setDraft(event.target.value);
              setError("");
            }}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-footer">
          <button type="button" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
