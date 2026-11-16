import { userMessage } from "../../services/errors";
import { useState } from "react";
import { Modal } from "../../components/Modal";
import {
  basicPresets,
  type Tag,
  type TagInput,
  type ThemePreset,
} from "./types";
import { tagsApi } from "./service";
export function TagSettings({
  tag,
  presets,
  onClose,
  onSaved,
}: {
  tag: Tag | null;
  presets: ThemePreset[];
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
            await tagsApi.save(draft);
            await onSaved();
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
            disabled={busy}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
          />
        </label>
        <label>
          Description
          <textarea
            maxLength={2000}
            value={draft.description}
            disabled={busy}
            onChange={(e) =>
              setDraft({ ...draft, description: e.target.value })
            }
          />
        </label>
        <label>
          Theme preset
          <select
            value={draft.themeId}
            disabled={busy}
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
            disabled={busy}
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
            {busy ? "Saving…" : tag ? "Save collection" : "Create collection"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
