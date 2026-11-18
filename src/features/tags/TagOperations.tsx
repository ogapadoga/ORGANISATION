import { userMessage } from "../../services/errors";
import { useState } from "react";
import { Modal } from "../../components/Modal";
import { tagsApi } from "./service";
import type { Tag } from "./types";
export function TagOperations({
  tag,
  tags,
  operation,
  onClose,
  onSaved,
}: {
  tag: Tag;
  tags: Tag[];
  operation: "merge" | "duplicate";
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [target, setTarget] = useState("");
  const [name, setName] = useState(`${tag.name.slice(0, 70)} copy`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal
      title={
        operation === "merge" ? "Merge collection?" : "Duplicate collection"
      }
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      {operation === "merge" ? (
        <>
          <p>
            All people tagged “{tag.name}” will receive the destination
            collection. “{tag.name}” and its theme configuration will then be
            removed. The destination theme is kept. People and linked folders
            are never deleted.
          </p>
          <label>
            Merge into
            <select
              aria-label="Merge into"
              value={target}
              disabled={busy}
              onChange={(e) => setTarget(e.target.value)}
            >
              <option value="">Choose a destination</option>
              {tags
                .filter((t) => t.id !== tag.id)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </select>
          </label>
          <p>This action cannot be undone.</p>
        </>
      ) : (
        <>
          <p>
            Copy the theme and visual settings into a new, empty collection.
          </p>
          <label>
            New collection name
            <input
              autoFocus
              data-autofocus
              maxLength={80}
              value={name}
              disabled={busy}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        </>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="dialog-footer">
        <button disabled={busy} onClick={onClose}>
          Cancel
        </button>
        <button
          className={operation === "merge" ? "danger" : "primary"}
          disabled={busy || (operation === "merge" ? !target : !name.trim())}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              if (operation === "merge") await tagsApi.merge(tag.id, target);
              else
                await tagsApi.save(
                  {
                    ...tag,
                    id: null,
                    name: name.trim(),
                    pinned: false,
                  },
                  tag.folderId ?? undefined,
                );
              await onSaved();
              onClose();
            } catch (e) {
              setError(userMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy
            ? "Saving…"
            : operation === "merge"
              ? "Merge and remove source collection"
              : "Create duplicate"}
        </button>
      </div>
    </Modal>
  );
}
