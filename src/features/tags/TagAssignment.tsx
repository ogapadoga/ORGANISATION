import { userMessage } from "../../services/errors";
import { useEffect, useRef, useState } from "react";
import { runWorkspaceTask } from "../workspace/pending";
import { Modal } from "../../components/Modal";
import type { CollectionSuggestion, Tag } from "./types";
import { tagsApi } from "./service";
export function TagPicker({
  tags,
  selected,
  onChange,
  onCreated,
  onBusyChange,
  disabled = false,
}: {
  tags: Tag[];
  selected: string[];
  onChange: (ids: string[]) => void;
  onCreated: () => Promise<unknown>;
  onBusyChange?: (busy: boolean) => void;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const created = useRef<string | null>(null);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  async function create() {
    if (pending.current || disabled) return;
    pending.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setError("");
    try {
      await runWorkspaceTask(async () => {
        if (!created.current) {
          const id = await tagsApi.save({
            id: null,
            name: query.trim(),
            description: "",
            themeId: "minimal",
            overrides: {},
            pinned: false,
          });
          created.current = id;
          setNeedsRefresh(true);
          onChange([...selected, id]);
        }
        await onCreated();
        created.current = null;
        setNeedsRefresh(false);
        setQuery("");
      });
    } catch (e) {
      setError(
        created.current
          ? `Collection created, but the view could not refresh. ${userMessage(e)}`
          : userMessage(e),
      );
    } finally {
      pending.current = false;
      setBusy(false);
      onBusyChange?.(false);
    }
  }
  const matches = tags.filter((t) =>
    `${t.name} ${t.description}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <div className="tag-picker">
      <input
        aria-label="Search collections"
        placeholder="Search collections…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        disabled={disabled || busy || needsRefresh}
      />
      <div className="tag-picker-options">
        {matches.map((t) => (
          <label key={t.id}>
            <input
              type="checkbox"
              checked={selected.includes(t.id)}
              disabled={disabled || busy}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...selected, t.id]
                    : selected.filter((id) => id !== t.id),
                )
              }
            />
            <span>{t.name}</span>
          </label>
        ))}
        {!matches.length && (
          <p className="muted">
            {tags.length
              ? "No matching collections."
              : "No collections yet. Type a name to create one"}
          </p>
        )}
      </div>
      {needsRefresh ? (
        <button
          type="button"
          disabled={disabled || busy}
          onClick={() => void create()}
        >
          Retry collection refresh
        </button>
      ) : (
        query.trim() &&
        !tags.some(
          (t) => t.name.toLowerCase() === query.trim().toLowerCase(),
        ) && (
          <button
            type="button"
            disabled={disabled || busy || query.trim().length > 80}
            onClick={() => void create()}
          >
            + Create “{query.trim()}”
          </button>
        )
      )}
      <small>
        {selected.length} selected · New collections are created immediately;
        membership is saved with Apply or Save portrait.
      </small>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
export function TagAssignment({
  portraitIds,
  initial,
  tags,
  onClose,
  onSaved,
}: {
  portraitIds: string[];
  initial: string[];
  tags: Tag[];
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [selected, setSelected] = useState(initial);
  const [mode, setMode] = useState<"replace" | "add" | "remove">(
    portraitIds.length === 1 ? "replace" : "add",
  );
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [saved, setSaved] = useState(false);
  const pending = useRef(false),
    creatingRef = useRef(false),
    committed = useRef(false);
  const [error, setError] = useState("");
  const [suggested, setSuggested] = useState<CollectionSuggestion[]>([]);
  const single = portraitIds.length === 1 ? portraitIds[0] : null;
  useEffect(() => {
    if (!single) return;
    let live = true;
    // Suggestions are a hint: without a visual search index there are none to show.
    Promise.resolve()
      .then(() => tagsApi.suggest(single))
      .then((found) => live && setSuggested(found))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [single]);
  const names = new Map(tags.map((t) => [t.id, t.name]));
  const offers = suggested.filter(
    (s) => names.has(s.id) && !selected.includes(s.id),
  );
  return (
    <Modal
      title={
        portraitIds.length === 1
          ? "Manage collections"
          : `Collections for ${portraitIds.length} people`
      }
      onClose={() => {
        if (!pending.current && !creatingRef.current) onClose();
      }}
    >
      {portraitIds.length > 1 && (
        <label>
          Action
          <select
            value={mode}
            disabled={busy || creating || saved}
            onChange={(e) => {
              setMode(e.target.value as "add" | "remove");
              setSelected([]);
            }}
          >
            <option value="add">Add selected collections</option>
            <option value="remove">Remove selected collections</option>
          </select>
        </label>
      )}
      {offers.length > 0 && (
        <div
          className="tag-suggestions"
          role="group"
          aria-label="Suggested collections"
        >
          <span>Suggested from look-alike photos</span>
          {offers.map((s) => (
            <button
              type="button"
              className="tag-chip"
              key={s.id}
              disabled={busy || creating || saved}
              title={`${s.votes} of the ${s.neighbours} closest look-alikes are in this collection`}
              onClick={() => setSelected((v) => [...v, s.id])}
            >
              + {names.get(s.id)}
            </button>
          ))}
        </div>
      )}
      <TagPicker
        tags={tags}
        selected={selected}
        onChange={setSelected}
        onCreated={onSaved}
        onBusyChange={(value) => {
          creatingRef.current = value;
          setCreating(value);
        }}
        disabled={busy || saved}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-footer">
        <button disabled={busy || creating} onClick={onClose}>
          Cancel
        </button>
        <button
          className="primary"
          disabled={busy || creating}
          onClick={async () => {
            if (pending.current || creatingRef.current) return;
            pending.current = true;
            setBusy(true);
            setError("");
            try {
              await runWorkspaceTask(async () => {
                if (!committed.current) {
                  await tagsApi.assign(portraitIds, selected, mode);
                  committed.current = true;
                  setSaved(true);
                }
                await onSaved();
                onClose();
              });
            } catch (e) {
              setError(
                committed.current
                  ? `Collections saved, but the view could not refresh. ${userMessage(e)}`
                  : userMessage(e),
              );
            } finally {
              pending.current = false;
              setBusy(false);
            }
          }}
        >
          {busy
            ? saved
              ? "Refreshing…"
              : "Saving…"
            : saved
              ? "Retry refresh"
              : "Apply"}
        </button>
      </div>
    </Modal>
  );
}
