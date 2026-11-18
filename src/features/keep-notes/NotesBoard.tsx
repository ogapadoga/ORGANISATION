import { userMessage } from "../../services/errors";
import { registerPageLeave } from "../../app/pageLeave";
import { flushWorkspaceTasks, runWorkspaceTask } from "../workspace/pending";
import { flushKeepNotes } from "./draft";
import { Icon } from "../../components/Icon";
import { useCallback, useEffect, useRef, useState } from "react";
import { ProtectedDeleteModal } from "../../components/ProtectedDeleteModal";
import { registerNotesFlush } from "./draft";
import { ProjectPage } from "./ProjectPage";
import {
  filterNotes,
  newNote,
  noteColors,
  notes,
  type ProjectNote,
} from "./service";
import { recoveryDrafts, type NoteDraft } from "./draft";
import { trapToolTab } from "./focus";

function NoteEditor({
  initial,
  onSaved,
  onClose,
  onBusy,
  recovery,
  warning,
}: {
  recovery: NoteDraft | null;
  warning: string;
  initial: ProjectNote;
  onSaved: (v: ProjectNote) => void;
  onClose: () => void;
  onBusy: (v: boolean) => void;
}) {
  const [value, setValue] = useState(initial),
    [error, setError] = useState(""),
    [status, setStatus] = useState(
      recovery
        ? "Recovered draft - not saved"
        : initial.revision
          ? "Saved locally"
          : "New note",
    ),
    [labels, setLabels] = useState(initial.labels.join(", "));
  const draft = useRef(initial),
    base = useRef<ProjectNote | null>(
      recovery && recovery.draft.id === initial.id
        ? recovery.base
        : initial.revision
          ? initial
          : null,
    ),
    source = useRef(recovery),
    acknowledgement = useRef<{ sent: ProjectNote; saved: ProjectNote } | null>(
      null,
    ),
    dirty = useRef(!!recovery),
    pending = useRef<Promise<void> | null>(null);
  const update = useCallback(
    (next: ProjectNote) => {
      draft.current = next;
      dirty.current = true;
      setValue(next);
      setStatus("Saving…");
      onBusy(true);
      const retained = recoveryDrafts.put(
        "project_note",
        next.id,
        base.current,
        next,
        next.title || "Untitled project note",
      );
      if (!retained) setError(recoveryDrafts.error());
    },
    [onBusy],
  );
  const flush = useCallback(async () => {
    if (pending.current) await pending.current;
    if (!dirty.current) return;
    const task = (async () => {
      while (dirty.current || acknowledgement.current) {
        try {
          if (!acknowledgement.current) {
            const sent = draft.current;
            const saved = await notes.save(sent);
            onSaved(saved);
            base.current = saved;
            const next =
              draft.current === sent
                ? saved
                : {
                    ...draft.current,
                    revision: saved.revision,
                    updatedAt: saved.updatedAt,
                  };
            draft.current = next;
            setValue(next);
            acknowledgement.current = { sent, saved };
          }
          const ack = acknowledgement.current;
          // Retry recovery cleanup independently of an already committed save.
          // Capture the latest in-memory value first if a prior storage write failed.
          const latest = draft.current;
          if (
            !recoveryDrafts.put(
              "project_note",
              latest.id,
              ack.saved,
              latest,
              latest.title,
            ) ||
            !recoveryDrafts.acknowledge(
              "project_note",
              ack.sent.id,
              ack.saved,
              ack.sent,
            )
          )
            throw new Error(
              "Saved to Notes, but recovery storage cleanup failed. Keep this editor open and retry. " +
                recoveryDrafts.error(),
            );
          if (
            source.current &&
            source.current.draft.id !== ack.saved.id &&
            !recoveryDrafts.discard(
              "project_note",
              source.current.draft.id,
              source.current,
            )
          )
            throw new Error(
              "The recovered copy is saved, but its source recovery draft could not be cleared. Retry before closing.",
            );
          source.current = null;
          acknowledgement.current = null;
          dirty.current = draft.current !== ack.saved;
          setError("");
          if (!dirty.current) {
            setStatus("Saved locally");
            onBusy(false);
          }
        } catch (e) {
          setError(userMessage(e));
          setStatus(
            acknowledgement.current
              ? "Saved to Notes — recovery cleanup needs retry"
              : "Not saved — retry",
          );
          onBusy(true);
          throw e;
        }
      }
    })();
    pending.current = task;
    try {
      await task;
    } finally {
      pending.current = null;
    }
  }, [onBusy, onSaved]);
  useEffect(() => {
    if (!dirty.current) return;
    const timer = setTimeout(() => {
      void flush().catch(() => {
        /* flush displays the failure and preserves the recoverable draft. */
      });
    }, 700);
    return () => clearTimeout(timer);
  }, [value, flush]);
  useEffect(() => registerNotesFlush(flush), [flush]);
  useEffect(() => {
    if (recovery) onBusy(true);
  }, [recovery, onBusy]);
  const close = async () => {
    try {
      await flush();
      onBusy(false);
      onClose();
    } catch {
      /* Retain the editor and recovery draft. */
    }
  };
  const setLabelText = (text: string) => {
    setLabels(text);
    const list = Array.from(
      new Map(
        text
          .split(",")
          .map((v) => v.trim())
          .filter(Boolean)
          .map((v) => [v.toLowerCase(), v]),
      ).values(),
    );
    update({ ...draft.current, labels: list });
  };
  return (
    <div
      className="note-editor-backdrop"
      onKeyDown={(e) => {
        trapToolTab(e);
        if (
          e.key === "Escape" ||
          (e.key === "Enter" && (e.ctrlKey || e.metaKey))
        ) {
          e.preventDefault();
          e.stopPropagation();
          void close();
        }
      }}
    >
      <section
        className={`note-editor note-color-${value.color}`}
        aria-label="Edit project note"
      >
        <div className="note-editor-heading">
          <input
            autoFocus
            data-autofocus
            aria-label="Note title"
            placeholder="Title"
            maxLength={200}
            value={value.title}
            onChange={(e) =>
              update({ ...draft.current, title: e.target.value })
            }
          />
          <button
            aria-label="Pin note"
            aria-pressed={value.pinned}
            onClick={() => update({ ...draft.current, pinned: !value.pinned })}
          >
            <Icon name="pin" /> {value.pinned ? "Pinned" : "Pin"}
          </button>
        </div>
        <textarea
          aria-label="Note text"
          placeholder="Take a note…"
          maxLength={20000}
          value={value.body}
          onChange={(e) => update({ ...draft.current, body: e.target.value })}
        />
        <div className="note-checklist">
          {value.items.map((item) => (
            <div className={item.checked ? "checked" : ""} key={item.id}>
              <input
                type="checkbox"
                aria-label={`Complete ${item.text || "item"}`}
                checked={item.checked}
                onChange={(e) =>
                  update({
                    ...draft.current,
                    items: draft.current.items.map((i) =>
                      i.id === item.id
                        ? { ...i, checked: e.target.checked }
                        : i,
                    ),
                  })
                }
              />
              <input
                aria-label="Checklist item"
                placeholder="List item"
                maxLength={2000}
                value={item.text}
                onChange={(e) =>
                  update({
                    ...draft.current,
                    items: draft.current.items.map((i) =>
                      i.id === item.id ? { ...i, text: e.target.value } : i,
                    ),
                  })
                }
              />
              <button
                aria-label="Remove checklist item"
                onClick={() =>
                  update({
                    ...draft.current,
                    items: draft.current.items.filter((i) => i.id !== item.id),
                  })
                }
              >
                <Icon name="close" size={16} />
              </button>
            </div>
          ))}
        </div>
        <button
          disabled={value.items.length >= 200}
          onClick={() =>
            update({
              ...draft.current,
              items: [
                ...draft.current.items,
                { id: crypto.randomUUID(), text: "", checked: false },
              ],
            })
          }
        >
          + List item
        </button>
        <label className="note-label-field">
          Labels{" "}
          <input
            aria-label="Note labels"
            placeholder="Work, Ideas, To do"
            value={labels}
            onChange={(e) => setLabelText(e.target.value)}
          />
        </label>
        <fieldset className="note-colors">
          <legend>Note colour</legend>
          {noteColors.map((c) => (
            <button
              key={c}
              className={`note-color-${c}`}
              aria-label={`${c} note colour`}
              aria-pressed={value.color === c}
              onClick={() => update({ ...draft.current, color: c })}
            >
              {value.color === c ? "✓" : ""}
            </button>
          ))}
        </fieldset>
        {warning && <p role="alert">{warning}</p>}
        {error && <p role="alert">{error}</p>}
        <footer>
          <span role="status">{status}</span>
          <button
            onClick={() =>
              void flush().catch(() => {
                /* flush displays the failure and preserves the recoverable draft. */
              })
            }
          >
            Save now
          </button>
          <button onClick={() => void close()}>Close note</button>
        </footer>
      </section>
    </div>
  );
}
export function NotesBoard({
  initialId,
  projectName,
  onClose,
  onBusy,
}: {
  initialId?: string;
  projectName: string;
  onClose: () => void;
  onBusy: (v: boolean) => void;
}) {
  const [values, setValues] = useState<ProjectNote[]>([]),
    [loaded, setLoaded] = useState(false),
    [query, setQuery] = useState(""),
    [view, setView] = useState("notes"),
    [label, setLabel] = useState(""),
    [list, setList] = useState(false),
    [editor, setEditor] = useState<ProjectNote | null>(null),
    [deleting, setDeleting] = useState<ProjectNote | null>(null),
    [error, setError] = useState(""),
    [working, setWorking] = useState(false);
  const [recovering, setRecovering] = useState<NoteDraft | null>(null);
  const [recoveries, setRecoveries] = useState<NoteDraft[]>([]);
  const [warning, setWarning] = useState("");
  const refreshRecovery = useCallback(() => {
    setRecoveries(recoveryDrafts.list());
    setWarning(recoveryDrafts.error());
  }, []);
  useEffect(() => {
    const fault = () => setWarning(recoveryDrafts.error());
    window.addEventListener("organisation-notes-recovery", fault);
    return () =>
      window.removeEventListener("organisation-notes-recovery", fault);
  }, []);
  const openRecovery = (pending: NoteDraft, current: ProjectNote[]) => {
    const saved = current.find((n) => n.id === pending.draft.id);
    const conflict = (saved?.revision ?? 0) !== (pending.base?.revision ?? 0);
    setRecovering(pending);
    setEditor(
      conflict
        ? {
            ...pending.draft,
            id: crypto.randomUUID(),
            revision: 0,
            title: pending.draft.title.slice(0, 180) + " (recovered copy)",
          }
        : pending.draft,
    );
  };
  const [visibleLimit, setVisibleLimit] = useState(120);
  useEffect(() => {
    setVisibleLimit(120);
  }, [query, view, label]);
  const dirty = useRef(false);
  const editorBusy = useCallback(
    (v: boolean) => {
      dirty.current = v;
      onBusy(v);
    },
    [onBusy],
  );
  const saved = useCallback(
    (v: ProjectNote) =>
      setValues((all) => [...all.filter((n) => n.id !== v.id), v]),
    [],
  );
  useEffect(() => {
    void notes
      .load()
      .then((v) => {
        setValues(v);
        setLoaded(true);
        const pending = recoveryDrafts.list();
        setRecoveries(pending);
        setWarning(recoveryDrafts.error());
        const target =
          initialId && v.find((n) => n.id === initialId && n.state !== "trash");
        const draft = initialId
          ? pending.find((d) => d.draft.id === initialId)
          : pending[0];
        if (target && target.state === "archived") setView("archive");
        if (draft) openRecovery(draft, v);
        else if (target) setEditor(target);
        else if (initialId) setError("This note is no longer available.");
      })
      .catch((e) => setError(userMessage(e)));
  }, [initialId]);
  const action = async (fn: () => Promise<void>) => {
    setWorking(true);
    onBusy(true);
    setError("");
    try {
      await runWorkspaceTask(fn);
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setWorking(false);
      onBusy(dirty.current);
    }
  };
  const modify = (v: ProjectNote) =>
    void action(async () => saved(await notes.save(v)));
  const labels = Array.from(
    new Set(values.filter((n) => n.state !== "trash").flatMap((n) => n.labels)),
  ).sort((a, b) => a.localeCompare(b));
  const shown = filterNotes(values, view, query, label);
  useEffect(
    () =>
      registerPageLeave(async () => {
        if (deleting)
          throw new Error("Finish or cancel the note deletion first.");
        await flushKeepNotes();
        await flushWorkspaceTasks();
      }),
    [deleting],
  );
  return (
    <ProjectPage
      title="Notes"
      project={projectName}
      onClose={onClose}
      busy={!!editor || !!deleting || working}
    >
      {!editor && warning && (
        <p role="alert" className="project-error">
          {warning}
        </p>
      )}
      {!editor && recoveries.length > 0 && (
        <section aria-label="Notes recovery drafts">
          <h2>Recover unsaved notes</h2>
          {recoveries.map((entry) => (
            <div key={entry.draft.id}>
              <span>{entry.draft.title || "Untitled note"}</span>
              <button onClick={() => openRecovery(entry, values)}>
                Recover note
              </button>
              <button
                onClick={() => {
                  if (
                    recoveryDrafts.discard(
                      "project_note",
                      entry.draft.id,
                      entry,
                    )
                  )
                    refreshRecovery();
                  else setWarning(recoveryDrafts.error());
                }}
              >
                Discard recovery draft
              </button>
            </div>
          ))}
        </section>
      )}
      <div className="notes-toolbar" inert={!!editor || !!deleting}>
        <input
          aria-label="Search notes"
          type="search"
          placeholder="Search notes, lists and labels…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button aria-pressed={list} onClick={() => setList(!list)}>
          {list ? "Grid view" : "List view"}
        </button>
        <span>
          {values.filter((v) => v.state !== "trash").length} notes · Saved
          locally
        </span>
      </div>
      <div className="notes-layout" inert={!!editor || !!deleting}>
        <nav aria-label="Notes sections">
          <button
            aria-pressed={view === "notes" && !label}
            onClick={() => {
              setView("notes");
              setLabel("");
            }}
          >
            <Icon name="notes" /> Notes
          </button>
          <button
            aria-pressed={view === "pinned"}
            onClick={() => {
              setView("pinned");
              setLabel("");
            }}
          >
            <Icon name="pin" /> Pinned
          </button>
          <button
            aria-pressed={view === "archive"}
            onClick={() => {
              setView("archive");
              setLabel("");
            }}
          >
            <Icon name="archive" /> Archive
          </button>
          <button
            aria-pressed={view === "trash"}
            onClick={() => {
              setView("trash");
              setLabel("");
            }}
          >
            <Icon name="trash" /> Trash
          </button>
          <h3>Labels</h3>
          {labels.map((l) => (
            <button
              key={l}
              aria-pressed={label === l}
              onClick={() => {
                setLabel(l);
                setView("notes");
              }}
            >
              # {l}
            </button>
          ))}
        </nav>
        <main className="notes-main">
          {view !== "trash" && (
            <div className="note-composer">
              <button
                disabled={!loaded || working}
                onClick={() => setEditor(newNote())}
              >
                Take a note…
              </button>
              <button
                disabled={!loaded || working}
                aria-label="New checklist"
                onClick={() => setEditor(newNote(true))}
              >
                <Icon name="check" size={16} /> New list
              </button>
            </div>
          )}
          {error && (
            <p role="alert" className="project-error">
              {error}
            </p>
          )}
          {!loaded && !error && <p role="status">Loading notes…</p>}
          <h2>
            {label ||
              (view === "archive"
                ? "Archive"
                : view === "trash"
                  ? "Trash"
                  : view === "pinned"
                    ? "Pinned notes"
                    : "Your notes")}
          </h2>
          {view === "trash" && (
            <p>
              Notes stay here until you restore them or explicitly delete them
              forever.
            </p>
          )}
          <div className={`note-cards${list ? " note-list" : ""}`}>
            {shown.slice(0, visibleLimit).map((n) => (
              <article
                key={n.id}
                data-note-id={n.id}
                className={`note-card note-color-${n.color}`}
              >
                <button
                  className="note-card-content"
                  disabled={working || n.state === "trash"}
                  onClick={() => setEditor(n)}
                  aria-label={`Edit ${n.title || "Untitled note"}`}
                >
                  {n.pinned && (
                    <span className="note-pin">
                      <Icon name="pin" />
                    </span>
                  )}
                  {n.title && <h3>{n.title}</h3>}
                  {n.body && <p>{n.body}</p>}
                  {!n.title && !n.body && !n.items.length && (
                    <p className="note-empty-title">Empty note</p>
                  )}
                  {n.items.length > 0 && (
                    <ul>
                      {n.items.map((i) => (
                        <li key={i.id} className={i.checked ? "checked" : ""}>
                          {i.checked ? "☑" : "☐"} {i.text || "List item"}
                        </li>
                      ))}
                    </ul>
                  )}
                </button>
                <div className="note-labels">
                  {n.labels.map((l) => (
                    <button
                      key={l}
                      onClick={() => {
                        setLabel(l);
                        setView("notes");
                      }}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                <div className="note-card-actions">
                  {n.state === "trash" ? (
                    <>
                      <button
                        disabled={working}
                        onClick={() => modify({ ...n, state: "active" })}
                      >
                        Restore
                      </button>
                      <button
                        disabled={working}
                        onClick={() => {
                          setDeleting(n);
                          onBusy(true);
                        }}
                      >
                        Delete forever…
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        disabled={working}
                        aria-label={`${n.pinned ? "Unpin" : "Pin"} ${n.title || "note"}`}
                        onClick={() => modify({ ...n, pinned: !n.pinned })}
                      >
                        {n.pinned ? "Unpin" : "Pin"}
                      </button>
                      <button
                        disabled={working}
                        onClick={() =>
                          modify({
                            ...n,
                            state:
                              n.state === "archived" ? "active" : "archived",
                          })
                        }
                      >
                        {n.state === "archived" ? "Unarchive" : "Archive"}
                      </button>
                      <button
                        disabled={working}
                        onClick={() =>
                          modify({
                            ...n,
                            id: crypto.randomUUID(),
                            revision: 0,
                            title: n.title
                              ? `${n.title.slice(0, 192)} (copy)`
                              : "Copy",
                            position: newNote().position,
                          })
                        }
                      >
                        Copy
                      </button>
                      <button disabled={working} onClick={() => setDeleting(n)}>
                        Trash
                      </button>
                    </>
                  )}
                </div>
              </article>
            ))}
          </div>
          {shown.length > visibleLimit && (
            <button onClick={() => setVisibleLimit((v) => v + 120)}>
              Show more notes ({shown.length - visibleLimit} remaining)
            </button>
          )}
          {loaded && !shown.length && (
            <div className="notes-empty">
              <Icon name="notes" size={40} />
              <h2>
                {query || label
                  ? "No matching notes"
                  : "A place for your ideas"}
              </h2>
              <p>
                {view === "trash"
                  ? "Your trash is empty."
                  : "Capture a thought or start a checklist. Everything stays on this computer."}
              </p>
            </div>
          )}
        </main>
      </div>
      {editor && (
        <NoteEditor
          key={editor.id}
          initial={editor}
          recovery={recovering}
          warning={warning}
          onSaved={saved}
          onBusy={editorBusy}
          onClose={() => {
            setEditor(null);
            setRecovering(null);
            refreshRecovery();
          }}
        />
      )}
      {deleting && (
        <ProtectedDeleteModal
          title={
            deleting.state === "trash"
              ? "Delete note forever"
              : "Move note to Trash?"
          }
          onClose={() => !working && setDeleting(null)}
        >
          <p>{deleting.title || "Untitled note"}</p>
          <p>
            {deleting.state === "trash"
              ? "This permanently removes this note."
              : "You can restore this note from Trash."}
          </p>
          <button
            data-autofocus
            disabled={working}
            onClick={() => setDeleting(null)}
          >
            Cancel
          </button>
          <button
            disabled={working}
            onClick={() =>
              void action(async () => {
                if (deleting.state === "trash") {
                  await notes.delete(deleting);
                  setValues((all) =>
                    all.filter((note) => note.id !== deleting.id),
                  );
                } else saved(await notes.save({ ...deleting, state: "trash" }));
                setDeleting(null);
              })
            }
          >
            {deleting.state === "trash" ? "Delete forever" : "Move to Trash"}
          </button>
        </ProtectedDeleteModal>
      )}
    </ProjectPage>
  );
}
