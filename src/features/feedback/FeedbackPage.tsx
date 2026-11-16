import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { ProtectedDeleteModal } from "../../components/ProtectedDeleteModal";
import {
  categories,
  feedback,
  priorities,
  statuses,
  type Category,
  type FeedbackNote,
} from "./service";
import { FeedbackDraft, flushFeedback, setActiveFeedbackDraft } from "./draft";
import "./feedback.css";

const label = (value: string) =>
  value.replaceAll("-", " ").replace(/^./, (c) => c.toUpperCase());
const date = (value: string) =>
  new Date(value).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
function NoteEditor({
  note,
  onSaved,
  onAction,
  onDiscard,
}: {
  note: FeedbackNote;
  onSaved: (note: FeedbackNote) => void;
  onAction: (action: "duplicate" | "archive" | "delete") => void;
  onDiscard: () => void;
}) {
  const [draft, setDraft] = useState(note);
  const [saveState, setSaveState] = useState("All changes saved");
  const savedCallback = useRef(onSaved);
  savedCallback.current = onSaved;
  const [writer] = useState(
    () =>
      new FeedbackDraft(
        note,
        feedback.save,
        (saved) => savedCallback.current(saved),
        setSaveState,
      ),
  );
  useEffect(() => {
    setActiveFeedbackDraft(writer);
    return () => {
      setActiveFeedbackDraft(null);
    };
  }, [writer]);
  const change = (values: Partial<FeedbackNote>) => {
    const next = { ...draft, ...values };
    setDraft(next);
    writer.update(next);
  };
  return (
    <section className="feedback-editor" aria-label="Feedback note editor">
      <div className="feedback-editor-top">
        <span
          role="status"
          className={saveState.startsWith("Not saved") ? "error" : ""}
        >
          {saveState}
        </span>
        <button onClick={() => void writer.flush().catch(() => undefined)}>
          Save now
        </button>
        {saveState.startsWith("Not saved") && (
          <button onClick={onDiscard}>Discard unsaved changes</button>
        )}
      </div>
      <label className="feedback-title-label">
        Title
        <input
          aria-label="Note title"
          value={draft.title}
          maxLength={200}
          placeholder="Give your feedback a title"
          onChange={(e) => change({ title: e.target.value })}
        />
      </label>
      <div className="feedback-fields">
        <label>
          Category
          <select
            aria-label="Category"
            value={draft.category}
            onChange={(e) => change({ category: e.target.value as Category })}
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Priority
          <select
            aria-label="Priority"
            value={draft.priority}
            onChange={(e) => change({ priority: Number(e.target.value) })}
          >
            {priorities.map((p, i) => (
              <option key={p} value={i}>
                {p}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select
            aria-label="Status"
            value={draft.status}
            onChange={(e) =>
              change({ status: e.target.value as FeedbackNote["status"] })
            }
          >
            {statuses.map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="feedback-body-label">
        Notes
        <textarea
          aria-label="Note content"
          value={draft.body}
          maxLength={100000}
          placeholder="What should change? Add details, examples, or steps to reproduce a problem…"
          onChange={(e) => change({ body: e.target.value })}
        />
      </label>
      <div className="feedback-editor-footer">
        <small>{draft.body.length.toLocaleString()} / 100,000 characters</small>
        <div>
          <button onClick={() => onAction("duplicate")}>Duplicate</button>
          <button onClick={() => onAction("archive")}>
            {note.archived ? "Unarchive" : "Archive"}
          </button>
          <button
            className="feedback-delete"
            onClick={() => onAction("delete")}
          >
            Delete note
          </button>
        </div>
      </div>
    </section>
  );
}
export function FeedbackPage({
  onBack,
  onBackups,
}: {
  onBack: () => void;
  onBackups: () => void;
}) {
  const [notes, setNotes] = useState<FeedbackNote[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [category, setCategory] = useState<Category | "all">("all");
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const [sort, setSort] = useState("updated");
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<FeedbackNote | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [drop, setDrop] = useState<string | null>(null);
  const reload = useCallback(async () => {
    const rows = await feedback.load();
    setNotes(rows);
    setLoaded(true);
    return rows;
  }, []);
  useEffect(() => {
    void reload().catch((e) => setError(String(e)));
  }, [reload]);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await flushFeedback();
      await action();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const note = notes.find((item) => item.id === selected);
  const scope = notes.filter((item) => item.archived === archived);
  const visible = scope
    .filter(
      (item) =>
        (category === "all" || item.category === category) &&
        `${item.title}\n${item.body}`
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => {
      if (sort === "priority")
        return (
          b.priority - a.priority || b.updatedAt.localeCompare(a.updatedAt)
        );
      if (sort === "category")
        return (
          a.category.localeCompare(b.category) ||
          b.updatedAt.localeCompare(a.updatedAt)
        );
      if (sort === "manual")
        return a.sortOrder - b.sortOrder || a.id.localeCompare(b.id);
      return b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id);
    });
  const canOrder =
    category !== "all" && !query.trim() && sort === "manual" && !busy;
  const saveRow = useCallback(
    (saved: FeedbackNote) =>
      setNotes((items) =>
        items.map((item) => (item.id === saved.id ? saved : item)),
      ),
    [],
  );
  const create = () =>
    void run(async () => {
      const created = await feedback.save({
        id: null,
        title: "Untitled feedback",
        body: "",
        category: category === "all" ? "ideas" : category,
        priority: 1,
        status: "open",
        archived: false,
        revision: 0,
      });
      await reload();
      setArchived(false);
      setQuery("");
      setSelected(created.id);
    });
  const action = (kind: "duplicate" | "archive" | "delete") =>
    void run(async () => {
      const rows = await reload();
      const current = rows.find((item) => item.id === selected);
      if (!current) throw new Error("This note no longer exists.");
      if (kind === "delete") {
        setDeleting(current);
        return;
      }
      if (kind === "duplicate") {
        const copy = await feedback.save({
          ...current,
          id: null,
          title: `${current.title.slice(0, 193)} (copy)`,
          revision: 0,
          archived: false,
        });
        await reload();
        setArchived(false);
        setQuery("");
        setCategory(copy.category);
        setSelected(copy.id);
      } else {
        await feedback.save({ ...current, archived: !current.archived });
        setSelected(null);
        await reload();
      }
    });
  const move = (id: string, before: string) =>
    void run(async () => {
      await feedback.move(id, before);
      await reload();
    });
  return (
    <main className="feedback-page" aria-label="Feedback">
      <header className="feedback-header">
        <span className="feedback-brand">ORGANISATION</span>
        <div>
          <button
            disabled={busy}
            onClick={() => void run(async () => onBackups())}
          >
            Backup & Restore
          </button>
          <button
            disabled={busy}
            onClick={() => void run(async () => onBack())}
          >
            ← Portraits
          </button>
        </div>
      </header>
      <div className="feedback-heading">
        <div>
          <h1>Feedback</h1>
          <p>Keep ideas and development notes in one place.</p>
        </div>
        <button className="primary" disabled={busy || !loaded} onClick={create}>
          + New note
        </button>
      </div>
      <nav
        className="feedback-tabs"
        role="tablist"
        aria-label="Feedback categories"
      >
        {[{ id: "all", name: "All", colour: "#e6edf6" }, ...categories].map(
          (c) => (
            <button
              key={c.id}
              role="tab"
              id={`feedback-tab-${c.id}`}
              aria-controls="feedback-notes-panel"
              aria-selected={category === c.id}
              tabIndex={category === c.id ? 0 : -1}
              style={{ "--feedback-accent": c.colour } as CSSProperties}
              onClick={() => setCategory(c.id as Category | "all")}
              onKeyDown={(event) => {
                if (
                  !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                    event.key,
                  )
                )
                  return;
                event.preventDefault();
                const tabs = Array.from(
                  event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>(
                    '[role="tab"]',
                  ),
                );
                const index = tabs.indexOf(event.currentTarget);
                const target =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? tabs.length - 1
                      : (index +
                          (event.key === "ArrowRight" ? 1 : -1) +
                          tabs.length) %
                        tabs.length;
                tabs[target].click();
                tabs[target].focus();
              }}
            >
              {c.name}
              <span>
                {c.id === "all"
                  ? scope.length
                  : scope.filter((item) => item.category === c.id).length}
              </span>
            </button>
          ),
        )}
      </nav>
      <div className="feedback-tools">
        <input
          type="search"
          aria-label="Search feedback"
          placeholder="Search titles and notes…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <label>
          Sort
          <select
            aria-label="Sort feedback"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
          >
            <option value="updated">Recently updated</option>
            <option value="priority">Priority</option>
            <option value="category">Category</option>
            <option value="manual">Manual order</option>
          </select>
        </label>
        <label className="feedback-archive-toggle">
          <input
            type="checkbox"
            checked={archived}
            onChange={(e) => setArchived(e.target.checked)}
          />
          Archived notes
        </label>
      </div>
      {error && (
        <div className="feedback-error" role="alert">
          {error}
          <button
            onClick={() =>
              void run(async () => {
                await reload();
              })
            }
          >
            Retry
          </button>
        </div>
      )}
      <div className="feedback-workspace" aria-busy={busy}>
        <section
          className="feedback-list"
          id="feedback-notes-panel"
          role="tabpanel"
          aria-labelledby={`feedback-tab-${category}`}
        >
          <p className="feedback-list-caption">
            {visible.length} {visible.length === 1 ? "note" : "notes"}
            {canOrder ? " · Drag to arrange" : ""}
          </p>
          {sort === "manual" && !canOrder && (
            <p className="feedback-hint">
              Choose a category and clear search to arrange notes.
            </p>
          )}
          {!loaded ? (
            <p>Opening notes…</p>
          ) : !visible.length ? (
            <div className="feedback-empty">
              <h2>
                {query
                  ? "No matching notes"
                  : archived
                    ? "No archived notes"
                    : "Room for your next idea"}
              </h2>
              <p>
                {query
                  ? "Try another word, or clear your search."
                  : archived
                    ? "Archived notes will be kept here."
                    : "Create a note to start collecting feedback."}
              </p>
              {query && (
                <button onClick={() => setQuery("")}>Clear search</button>
              )}
            </div>
          ) : (
            visible.map((item, index) => (
              <article
                key={item.id}
                className={`feedback-card ${selected === item.id ? "selected" : ""} ${drop === item.id ? "drop-target" : ""} ${dragging === item.id ? "dragging" : ""}`}
                style={
                  {
                    "--feedback-accent": categories.find(
                      (c) => c.id === item.category,
                    )?.colour,
                  } as CSSProperties
                }
                draggable={canOrder}
                onDragStart={(e) => {
                  if (!canOrder) {
                    e.preventDefault();
                    return;
                  }
                  e.dataTransfer.setData(
                    "application/x-organisation-feedback",
                    item.id,
                  );
                  e.dataTransfer.effectAllowed = "move";
                  setDragging(item.id);
                }}
                onDragEnd={() => {
                  setDragging(null);
                  setDrop(null);
                }}
                onDragOver={(e) => {
                  if (
                    canOrder &&
                    e.dataTransfer.types.includes(
                      "application/x-organisation-feedback",
                    )
                  ) {
                    e.preventDefault();
                    setDrop(item.id);
                  }
                }}
                onDragLeave={() => setDrop(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  const id = e.dataTransfer.getData(
                    "application/x-organisation-feedback",
                  );
                  setDrop(null);
                  setDragging(null);
                  if (
                    canOrder &&
                    id !== item.id &&
                    visible.some((row) => row.id === id)
                  )
                    move(id, item.id);
                }}
              >
                <button
                  className="feedback-card-open"
                  aria-label={`Edit ${item.title}`}
                  aria-pressed={selected === item.id}
                  disabled={busy}
                  onClick={() => void run(async () => setSelected(item.id))}
                >
                  <div className="feedback-card-meta">
                    <span>
                      {categories.find((c) => c.id === item.category)?.name}
                    </span>
                    <span
                      className={`feedback-priority priority-${item.priority}`}
                    >
                      {priorities[item.priority]}
                    </span>
                  </div>
                  <h2>{item.title}</h2>
                  <p>{item.body || "Add your thoughts…"}</p>
                  <div className="feedback-card-meta">
                    <span>{label(item.status)}</span>
                    <time dateTime={item.updatedAt}>
                      {date(item.updatedAt)}
                    </time>
                  </div>
                </button>
                {canOrder && (
                  <div className="feedback-order-actions">
                    <button
                      disabled={index === 0}
                      aria-label={`Move ${item.title} earlier`}
                      onClick={() => move(item.id, visible[index - 1].id)}
                    >
                      ↑
                    </button>
                    <button
                      disabled={index === visible.length - 1}
                      aria-label={`Move ${item.title} later`}
                      onClick={() => move(visible[index + 1].id, item.id)}
                    >
                      ↓
                    </button>
                  </div>
                )}
              </article>
            ))
          )}
        </section>
        {note ? (
          <NoteEditor
            key={note.id}
            note={note}
            onSaved={saveRow}
            onAction={action}
            onDiscard={() => {
              setSelected(null);
              setError("");
              void reload().catch((e) => setError(String(e)));
            }}
          />
        ) : (
          <section className="feedback-editor feedback-editor-empty">
            <span aria-hidden="true">✎</span>
            <h2>Your development notebook</h2>
            <p>
              Select a note to edit, or create a new one.
              <br />
              Changes save automatically on this computer.
            </p>
          </section>
        )}
      </div>
      {deleting && (
        <ProtectedDeleteModal
          title="Delete feedback note?"
          onClose={() => setDeleting(null)}
        >
          <p>
            Delete “{deleting.title}”? You can archive it instead to keep it for
            later.
          </p>
          <div className="dialog-footer">
            <button data-autofocus onClick={() => setDeleting(null)}>
              Cancel
            </button>
            <button
              className="feedback-delete"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await feedback.remove(deleting);
                  setDeleting(null);
                  setSelected(null);
                  await reload();
                })
              }
            >
              Delete permanently
            </button>
          </div>
        </ProtectedDeleteModal>
      )}
    </main>
  );
}
