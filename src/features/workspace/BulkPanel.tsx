import { useContext, useState } from "react";
import type { Portrait, Section } from "../../types/domain";
import type { Tag } from "../tags/types";
import { WorkspaceContext } from "./WorkspaceContext";
import { SelectionContext } from "./useSelection";
import { ConfirmAction, Pages, Picture } from "./common";
import type { BulkEdit, ToolsAction } from "./types";
export function BulkPanel({
  people,
  sections,
  tags,
  onRoster,
}: {
  people: Portrait[];
  sections: Section[];
  tags: Tag[];
  onRoster: () => void;
}) {
  const ws = useContext(WorkspaceContext)!,
    selection = useContext(SelectionContext)!;
  const [query, setQuery] = useState(""),
    [page, setPage] = useState(0),
    [section, setSection] = useState(""),
    [names, setNames] = useState(false),
    [prefix, setPrefix] = useState("Unnamed"),
    [start, setStart] = useState(1),
    [notes, setNotes] = useState(""),
    [tagging, setTagging] = useState(false),
    [tagIds, setTagIds] = useState<string[]>([]),
    [tagMode, setTagMode] = useState<"add" | "remove" | "replace">("add"),
    [fieldId, setFieldId] = useState(""),
    [fieldValue, setFieldValue] = useState(""),
    [error, setError] = useState(""),
    [review, setReview] = useState<ToolsAction | null>(null);
  const shown = people.filter((p) =>
    `${p.displayName}\n${p.notes}`
      .toLocaleLowerCase()
      .includes(query.toLocaleLowerCase()),
  );
  const selected = people.filter((p) => selection.ids.has(p.id));
  const current = Math.min(
    page,
    Math.max(0, Math.ceil(shown.length / 100) - 1),
  );
  function prepare() {
    setError("");
    if (!selected.length) {
      setError("Select portraits first.");
      return;
    }
    if (!section && !names && !notes && !tagging && !fieldId) {
      setError("Choose at least one change to review.");
      return;
    }
    const edit: BulkEdit = { ids: selected.map((p) => p.id) };
    if (section) edit.sectionId = section;
    if (names) {
      edit.namePrefix = prefix;
      edit.start = start;
    }
    if (notes) edit.appendNotes = notes;
    if (tagging) {
      edit.tagIds = tagIds;
      edit.tagMode = tagMode;
    }
    if (fieldId) edit.fields = { [fieldId]: fieldValue };
    setReview({ kind: "bulk", edit });
  }
  return (
    <section aria-label="Bulk editing">
      <h2>Select and edit together</h2>
      <p>
        Use Ctrl-click, Shift-click or a selection box on the roster, or select
        people here. Each applied batch has one Undo.
      </p>
      <div className="tools-actions">
        <strong>{selected.length} selected</strong>
        <button
          onClick={() => {
            selection.setEnabled(true);
            onRoster();
          }}
        >
          Select on roster
        </button>
        <button
          onClick={() => {
            selection.setEnabled(true);
            selection.setIds(new Set(shown.map((p) => p.id)));
          }}
        >
          Select all {shown.length} matches
        </button>
        <button onClick={() => selection.setIds(new Set())}>
          Clear selection
        </button>
        <button
          disabled={!selected.length || ws.busy}
          onClick={() =>
            void ws.run({
              kind: "shortlist",
              ids: [
                ...new Set([
                  ...ws.data.shortlist,
                  ...selected.map((p) => p.id),
                ]),
              ],
            })
          }
        >
          Add selection to shortlist
        </button>
      </div>
      <div className="tools-split">
        <div>
          <label>
            Find portraits
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
            />
          </label>
          <div className="tools-people-list">
            {shown.slice(current * 100, current * 100 + 100).map((p) => (
              <label className="tools-person-row" key={p.id}>
                <input
                  type="checkbox"
                  checked={selection.ids.has(p.id)}
                  onChange={() => selection.select(p.id)}
                />
                <Picture path={p.thumbnailPath} name={p.displayName} />
                <span>
                  {p.displayName}
                  <small>
                    {sections.find((s) => s.id === p.sectionId)?.name}
                  </small>
                </span>
              </label>
            ))}
          </div>
          <Pages page={current} total={shown.length} onPage={setPage} />
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            prepare();
          }}
        >
          <h3>Changes to apply</h3>
          <label>
            Move to category
            <select
              aria-label="Move to category"
              value={section}
              onChange={(e) => setSection(e.target.value)}
            >
              <option value="">Keep current categories</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="tools-check">
            <input
              type="checkbox"
              checked={names}
              onChange={(e) => setNames(e.target.checked)}
            />
            Rename with a numbered prefix
          </label>
          <div className="tools-form-grid">
            <label>
              Prefix
              <input
                disabled={!names}
                value={prefix}
                maxLength={280}
                onChange={(e) => setPrefix(e.target.value)}
              />
            </label>
            <label>
              Start number
              <input
                disabled={!names}
                type="number"
                min={0}
                max={1000000}
                value={start}
                onChange={(e) => setStart(Number(e.target.value))}
              />
            </label>
          </div>
          <label>
            Append notes
            <textarea
              value={notes}
              maxLength={10000}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
          <label className="tools-check">
            <input
              type="checkbox"
              checked={tagging}
              onChange={(e) => setTagging(e.target.checked)}
            />
            Change collections
          </label>
          <select
            aria-label="Bulk collection operation"
            disabled={!tagging}
            value={tagMode}
            onChange={(e) => setTagMode(e.target.value as typeof tagMode)}
          >
            <option value="add">Add selected collections</option>
            <option value="remove">Remove selected collections</option>
            <option value="replace">
              Replace all collections with selection
            </option>
          </select>
          <div className="tools-checks">
            {tags.map((t) => (
              <label key={t.id}>
                <input
                  disabled={!tagging}
                  type="checkbox"
                  checked={tagIds.includes(t.id)}
                  onChange={(e) =>
                    setTagIds(
                      e.target.checked
                        ? [...tagIds, t.id]
                        : tagIds.filter((id) => id !== t.id),
                    )
                  }
                />
                {t.name}
              </label>
            ))}
          </div>
          <label>
            Custom field
            <select
              aria-label="Custom field"
              value={fieldId}
              onChange={(e) => setFieldId(e.target.value)}
            >
              <option value="">Keep custom fields</option>
              {ws.data.fields.map((f) => (
                <option value={f.id} key={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            New field value
            <input
              disabled={!fieldId}
              maxLength={2000}
              value={fieldValue}
              onChange={(e) => setFieldValue(e.target.value)}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <div className="tools-actions">
            <button
              type="submit"
              className="primary"
              disabled={!selected.length || ws.busy}
            >
              Review changes
            </button>
            <button
              type="button"
              className="danger"
              disabled={!selected.length || ws.busy}
              onClick={() =>
                setReview({ kind: "trash", ids: selected.map((p) => p.id) })
              }
            >
              Move selection to Recently Deleted
            </button>
          </div>
        </form>
      </div>
      {review && (
        <ConfirmAction
          deleteProtection={review.kind === "trash"}
          title={
            review.kind === "trash"
              ? "Move selected portraits to Recently Deleted?"
              : "Apply changes to selected portraits?"
          }
          busy={ws.busy}
          onClose={() => setReview(null)}
          onConfirm={() => ws.run(review)}
          danger={review.kind === "trash"}
        >
          <p>
            {review.kind === "bulk"
              ? review.edit.ids.length
              : review.kind === "trash"
                ? review.ids.length
                : 0}{" "}
            portraits will be affected. Linked folders and source files stay
            untouched.
          </p>
          {review.kind === "bulk" && (
            <>
              <p>
                {review.edit.sectionId
                  ? `Move to ${sections.find((s) => s.id === review.edit.sectionId)?.name}. `
                  : ""}
                {review.edit.tagIds
                  ? `${review.edit.tagMode} ${review.edit.tagIds.length} collections. `
                  : ""}
                {review.edit.appendNotes ? "Append notes. " : ""}
                {review.edit.fields ? "Update custom field. " : ""}
              </p>
              {review.edit.namePrefix && (
                <ol>
                  {review.edit.ids.slice(0, 5).map((id, i) => (
                    <li key={id}>
                      {people.find((p) => p.id === id)?.displayName} →{" "}
                      {review.edit.namePrefix}{" "}
                      {String((review.edit.start ?? 1) + i).padStart(3, "0")}
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
          <p>
            {review.kind === "trash"
              ? "Restore these portraits within 30 days from Recently Deleted."
              : "Ctrl+Z will undo this entire batch."}
          </p>
        </ConfirmAction>
      )}
    </section>
  );
}
