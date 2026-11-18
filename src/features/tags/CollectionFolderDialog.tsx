import { useEffect, useRef, useState } from "react";
import { Modal } from "../../components/Modal";
import { userMessage } from "../../services/errors";
import { runWorkspaceTask } from "../workspace/pending";
import { tagsApi } from "./service";
import type { CollectionFolder } from "./types";

export function CollectionFolderDialog({
  folder,
  onClose,
  onSaved,
}: {
  folder: CollectionFolder | null;
  onClose: () => void;
  onSaved: (id: string) => Promise<void>;
}) {
  const [name, setName] = useState(folder?.name ?? "");
  const [removing, setRemoving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [committed, setCommitted] = useState<string | null>(null);
  const [error, setError] = useState("");
  const cancel = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (removing) cancel.current?.focus();
  }, [removing]);
  const locked = busy || committed !== null;
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await runWorkspaceTask(async () => {
        let id = committed;
        if (id === null) {
          if (removing && folder) {
            await tagsApi.removeFolder(folder.id);
            id = "";
          } else id = await tagsApi.saveFolder(folder?.id ?? null, name.trim());
          setCommitted(id);
        }
        await onSaved(id);
      });
      onClose();
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      title={
        removing
          ? "Remove collection folder?"
          : folder
            ? "Manage collection folder"
            : "New collection folder"
      }
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {removing ? (
          <p>
            Collections in “{folder?.name}” will move to Unfiled. Their
            portraits, order and themes will be preserved.
          </p>
        ) : (
          <label>
            Folder name
            <input
              data-autofocus
              required
              maxLength={80}
              disabled={locked}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <div className="dialog-footer">
          {folder && !removing && (
            <button
              type="button"
              disabled={locked}
              onClick={() => {
                setRemoving(true);
                setError("");
              }}
            >
              Remove folder…
            </button>
          )}
          <button type="button" ref={cancel} disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button
            className={removing ? "danger" : "primary"}
            disabled={busy || (!removing && !name.trim())}
          >
            {committed !== null
              ? "Retry refresh"
              : removing
                ? "Remove folder"
                : folder
                  ? "Save name"
                  : "Create folder"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
