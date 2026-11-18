import { userMessage } from "../../services/errors";
import { useRef, useState } from "react";
import { Modal } from "../../components/Modal";
import {
  basicPresets,
  type Tag,
  type TagInput,
  type CollectionFolder,
  type ThemePreset,
} from "./types";
import { runWorkspaceTask } from "../workspace/pending";
import { tagsApi } from "./service";
export function TagSettings({
  tag,
  presets,
  folders = [],
  initialFolder = "",
  onClose,
  onSaved,
}: {
  tag: Tag | null;
  presets: ThemePreset[];
  folders?: CollectionFolder[];
  initialFolder?: string;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [draft, setDraft] = useState<TagInput>(
    tag ?? {
      id: null,
      name: "",
      description: "",
      themeId: "minimal",
      overrides: {},
      pinned: false,
    },
  );
  const original = useRef(tag).current;
  const [folder, setFolder] = useState(tag?.folderId ?? initialFolder);
  const [committed, setCommitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <Modal
      title={tag ? "Collection settings" : "Create collection"}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            await runWorkspaceTask(async () => {
              if (!committed) {
                const changed = folder !== (original?.folderId ?? "");
                if (changed && original && draft === original)
                  await tagsApi.moveToFolder(
                    original.id,
                    folder,
                    original.folderId ?? null,
                  );
                else if (changed) await tagsApi.save(draft, folder);
                else await tagsApi.save(draft);
                setCommitted(true);
              }
              await onSaved();
            });
            onClose();
          } catch (error) {
            setError(userMessage(error));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Collection name
          <input
            autoFocus
            data-autofocus
            required
            maxLength={80}
            value={draft.name}
            disabled={busy || committed}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </label>
        <label>
          Description
          <textarea
            maxLength={2000}
            value={draft.description}
            disabled={busy || committed}
            onChange={(e) =>
              setDraft({ ...draft, description: e.target.value })
            }
          />
        </label>
        {folders.length > 0 && (
          <label>
            Collection folder
            <select
              disabled={busy || committed}
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
            >
              <option value="">Unfiled</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Theme preset
          <select
            value={draft.themeId}
            disabled={busy || committed}
            onChange={(e) =>
              setDraft({ ...draft, themeId: e.target.value, overrides: {} })
            }
          >
            {basicPresets.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="tag-check">
          <input
            type="checkbox"
            checked={draft.pinned}
            disabled={busy || committed}
            onChange={(e) => setDraft({ ...draft, pinned: e.target.checked })}
          />
          Pin to the top of Collections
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
          <button className="primary" disabled={busy || !draft.name.trim()}>
            {busy
              ? "Saving…"
              : committed
                ? "Retry refresh"
                : tag
                  ? "Save collection"
                  : "Create collection"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
