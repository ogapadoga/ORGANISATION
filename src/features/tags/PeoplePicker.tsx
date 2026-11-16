import { userMessage } from "../../services/errors";
import { useMemo, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { Modal } from "../../components/Modal";
import type { Portrait, Section } from "../../types/domain";
import type { Tag } from "./types";
import { tagsApi } from "./service";
export function PeoplePicker({
  people,
  sections,
  tag,
  onSelected,
  onClose,
  onSaved,
}: {
  people: Portrait[];
  sections: Section[];
  tag?: Tag;
  onSelected?: (ids: string[]) => void;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("");
  const [mode, setMode] = useState<"add" | "remove">("add");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [top, setTop] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const matches = useMemo(
    () =>
      people
        .filter(
          (p) =>
            (!source || p.sectionId === source) &&
            `${p.displayName} ${p.notes}`
              .toLowerCase()
              .includes(query.trim().toLowerCase()) &&
            (!tag ||
              (mode === "remove"
                ? p.tagIds?.includes(tag.id)
                : !p.tagIds?.includes(tag.id))),
        )
        .sort((a, b) => a.displayName.localeCompare(b.displayName)),
    [people, source, query, tag, mode],
  );
  const start = Math.max(
    0,
    Math.min(Math.floor(top / 52) - 2, matches.length - 1),
  );
  return (
    <Modal
      title={tag ? `Assign people · ${tag.name}` : "Add people to collections"}
      className="people-picker"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <fieldset disabled={busy} className="people-picker-tools">
        {tag && (
          <label>
            Action
            <select
              aria-label="Action"
              value={mode}
              onChange={(e) => {
                setMode(e.target.value as "add" | "remove");
                setSelected(new Set());
                setTop(0);
              }}
            >
              <option value="add">Add to this collection</option>
              <option value="remove">Remove from this collection</option>
            </select>
          </label>
        )}
        <input
          autoFocus
          data-autofocus
          aria-label="Find people for collections"
          placeholder="Search names and notes…"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setTop(0);
          }}
        />
        <label>
          Original column
          <select
            aria-label="Original column"
            value={source}
            onChange={(e) => {
              setSource(e.target.value);
              setTop(0);
            }}
          >
            <option value="">All columns</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={() =>
            setSelected(new Set([...selected, ...matches.map((p) => p.id)]))
          }
        >
          Select all results
        </button>
        <button onClick={() => setSelected(new Set())}>Clear selection</button>
      </fieldset>
      <p>
        {selected.size} selected · {matches.length} matching people
        {tag && mode === "add"
          ? " · Already assigned people are excluded."
          : ""}
      </p>
      <div
        className="people-picker-scroll"
        key={`${query}-${source}-${mode}`}
        onScroll={(e) => setTop(e.currentTarget.scrollTop)}
      >
        <div style={{ height: matches.length * 52, position: "relative" }}>
          {matches.slice(start, start + 14).map((p, i) => (
            <label
              className="people-picker-row"
              key={p.id}
              style={{ top: (start + i) * 52 }}
            >
              <input
                type="checkbox"
                disabled={busy}
                checked={selected.has(p.id)}
                onChange={(e) =>
                  setSelected((old) => {
                    const next = new Set(old);
                    if (e.target.checked) next.add(p.id);
                    else next.delete(p.id);
                    return next;
                  })
                }
              />
              {p.thumbnailPath ? (
                <img src={convertFileSrc(p.thumbnailPath)} alt="" />
              ) : (
                <span className="people-picker-initial">
                  {p.displayName.slice(0, 1)}
                </span>
              )}
              <span>{p.displayName}</span>
              <small>{sections.find((s) => s.id === p.sectionId)?.name}</small>
            </label>
          ))}
        </div>
        {!matches.length && <p>No matching people.</p>}
      </div>
      <p className="muted">
        Only the selected collection memberships change. Other collections,
        portraits and linked folders are kept.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="dialog-footer">
        <button disabled={busy} onClick={onClose}>
          Cancel
        </button>
        <button
          className="primary"
          disabled={busy || !selected.size}
          onClick={async () => {
            if (!tag) {
              onSelected?.([...selected]);
              onClose();
              return;
            }
            setBusy(true);
            setError("");
            try {
              await tagsApi.assign([...selected], [tag.id], mode);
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
            : tag
              ? mode === "add"
                ? "Assign selected people"
                : "Remove selected memberships"
              : "Choose collections"}
        </button>
      </div>
    </Modal>
  );
}
