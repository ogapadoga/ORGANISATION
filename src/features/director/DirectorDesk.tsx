import { userMessage } from "../../services/errors";
import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { Portrait } from "../../types/domain";
import { registerPageLeave } from "../../app/pageLeave";
import { flushWorkspaceTasks, beginWorkspaceTask } from "../workspace/pending";
import { Modal } from "../../components/Modal";
import { ProtectedDeleteModal } from "../../components/ProtectedDeleteModal";
import { director } from "./service";
import {
  groupNodes,
  moveNodes,
  newBoard,
  newNode,
  removeNodes,
  type Board,
  type BoardView,
  type Kind,
} from "./model";
import { DeskCanvas } from "./DeskCanvas";
import { Inspector } from "./Inspector";
import { exportBoard } from "./export";
import { notes, type ProjectNote } from "../keep-notes/service";
import { cardText } from "./linkedNotes";
import { SavedNotePicker } from "./SavedNotePicker";
import "./director.css";
type Review =
  | { kind: "board"; view: BoardView }
  | { kind: "nodes"; ids: string[] }
  | { kind: "edge"; id: string };
export function DirectorDesk({
  people,
  initialTarget,
  onClose,
  onPortrait,
  onNote,
  onFolder,
  onRefresh,
}: {
  initialTarget?: { id: string; nodeId?: string };
  people: Portrait[];
  onClose: () => void;
  onPortrait: (id: string) => void;
  onNote?: (id: string) => void;
  onFolder: (portrait: Portrait) => void;
  onRefresh?: () => Promise<unknown>;
}) {
  const [boards, setBoards] = useState<BoardView[]>([]),
    [id, setId] = useState<string | null>(initialTarget?.id ?? null),
    [loaded, setLoaded] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [name, setName] = useState("New visual project"),
    [query, setQuery] = useState(""),
    [limit, setLimit] = useState(40),
    [selected, setSelected] = useState<Set<string>>(
      () => new Set(initialTarget?.nodeId ? [initialTarget.nodeId] : []),
    ),
    [inspect, setInspect] = useState<string | null>(
      initialTarget?.nodeId ?? null,
    ),
    [dirty, setDirty] = useState(false),
    [connecting, setConnecting] = useState(false),
    [edge, setEdge] = useState<string | null>(null),
    [review, setReview] = useState<Review | null>(null),
    [rename, setRename] = useState(false),
    [present, setPresent] = useState(false),
    [fitToken, setFitToken] = useState(0),
    [zoom, setZoom] = useState(1);
  const locked = useRef(false),
    previousFullscreen = useRef(false),
    presentationRef = useRef(false);
  const current = boards.find((v) => v.document.id === id),
    doc = current?.document;
  const initialFocus = useRef<HTMLButtonElement>(null);
  const [savedNoteOpen, setSavedNoteOpen] = useState<"copy" | "link" | null>(
    null,
  );
  const [sources, setSources] = useState<Map<string, ProjectNote> | null>(null);
  const [noteError, setNoteError] = useState(""),
    [noteAttempt, retryNotes] = useState(0);
  const hasLinks = doc?.nodes.some((n) => n.noteId) ?? false;
  useEffect(() => {
    if (!hasLinks) return;
    let current = true;
    setNoteError("");
    notes
      .load()
      .then((rows) => {
        if (current) setSources(new Map(rows.map((n) => [n.id, n])));
      })
      .catch((e) => {
        if (current) setNoteError(userMessage(e));
      });
    return () => {
      current = false;
    };
  }, [hasLinks, id, noteAttempt]);
  const dialog = useRef<HTMLElement>(null);

  useEffect(() => {
    if (present) dialog.current?.focus();
  }, [present]);
  useEffect(() => {
    void director
      .load()
      .then((values) => {
        setBoards(values);
        setLoaded(true);
      })
      .catch((e) => setError(userMessage(e)));
    initialFocus.current?.focus();
  }, []);
  useEffect(() => {
    setLimit(40);
  }, [query]);
  const update = (value: BoardView) => {
    setBoards((all) => [
      ...all.filter((v) => v.document.id !== value.document.id),
      value,
    ]);
    setId(value.document.id);
  };
  async function run(work: () => Promise<BoardView | void>): Promise<boolean> {
    if (locked.current) return false;
    const finish = beginWorkspaceTask();
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await work();
      if (result) update(result);
      return true;
    } catch (e) {
      setError(userMessage(e));
      return false;
    } finally {
      locked.current = false;
      setBusy(false);
      finish();
    }
  }
  const save = (next: Board) =>
    run(() => director.save(next, current?.revision ?? 0));
  const clear = () => {
    setSelected(new Set());
    setInspect(null);
    setDirty(false);
    setConnecting(false);
    setEdge(null);
  };
  const choose = (ids: Set<string>) => {
    if (dirty) {
      setNotice("Apply or cancel the item edits first.");
      return;
    }
    setSelected(ids);
    setInspect(null);
  };
  async function add(
    kind: Kind,
    portraitId: string | null = null,
    x?: number,
    y?: number,
  ) {
    if (!doc || dirty || busy) return;
    const n = {
      ...newNode(
        kind,
        x ?? 60 + (doc.nodes.length % 4) * 270,
        y ?? 60 + Math.floor(doc.nodes.length / 4) * 290,
      ),
      portraitId,
    };
    if (await save({ ...doc, nodes: [...doc.nodes, n] })) {
      setSelected(new Set([n.id]));
      setFitToken((v) => v + 1);
      if (kind !== "portrait") setInspect(n.id);
    }
  }
  async function reference() {
    if (!doc || dirty || busy) return;
    const picked = await open({
      directory: false,
      multiple: false,
      filters: [
        {
          name: "Reference images",
          extensions: ["jpg", "jpeg", "png", "webp"],
        },
      ],
    }).catch((e) => {
      setError(userMessage(e));
      return null;
    });
    if (typeof picked !== "string") return;
    const node = {
      ...newNode(
        "image",
        60 + (doc.nodes.length % 4) * 270,
        60 + Math.floor(doc.nodes.length / 4) * 290,
      ),
      title: picked.split(/[\\/]/).at(-1)?.slice(0, 200) ?? "Reference",
    };
    if (
      await run(async () => {
        node.source_path = await director.image(picked);
        return director.save(
          { ...doc, nodes: [...doc.nodes, node] },
          current!.revision,
        );
      })
    ) {
      setSelected(new Set([node.id]));
      setFitToken((v) => v + 1);
    }
  }
  async function presentation(enabled: boolean) {
    if (busy || dirty) return;
    try {
      const window = getCurrentWindow();
      if (enabled) {
        previousFullscreen.current = await window.isFullscreen();
        await window.setFullscreen(true);
      } else await window.setFullscreen(previousFullscreen.current);
      presentationRef.current = enabled;
      setPresent(enabled);
      setFitToken((v) => v + 1);
    } catch (e) {
      setError(`Presentation mode: ${userMessage(e)}`);
    }
  }
  useEffect(
    () => () => {
      if (presentationRef.current)
        void getCurrentWindow().setFullscreen(previousFullscreen.current);
    },
    [],
  );
  const candidates = people.filter((person) =>
    [person.displayName, person.notes]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const blocked = busy || dirty;
  const leaveState = useRef({
    busy,
    dirty,
    review,
    rename,
    edge,
    savedNoteOpen,
    present,
  });
  leaveState.current = {
    busy,
    dirty,
    review,
    rename,
    edge,
    savedNoteOpen,
    present,
  };
  useEffect(
    () =>
      registerPageLeave(async () => {
        await flushWorkspaceTasks();
        const state = leaveState.current;
        if (
          locked.current ||
          state.dirty ||
          state.review ||
          state.rename ||
          state.edge ||
          state.savedNoteOpen
        )
          throw new Error(
            "Finish or cancel the canvas edits before leaving Director’s Desk.",
          );
        if (state.present)
          await getCurrentWindow().setFullscreen(previousFullscreen.current);
        await onRefresh?.();
      }),
    [onRefresh],
  );
  const selectedNode = doc?.nodes.find((n) => n.id === inspect),
    selectedEdge = doc?.edges.find((e) => e.id === edge);
  const history = (redo: boolean) => {
    if (current && !blocked)
      void run(() =>
        director.history(current.document.id, current.revision, redo),
      );
    clear();
  };
  return (
    <section
      ref={dialog}
      tabIndex={-1}
      className={`director-desk ${present ? "desk-presentation" : ""}`}
      aria-label="Director’s Desk"
      onKeyDown={(event) => {
        if (
          !(event.ctrlKey || event.metaKey) ||
          event.key.toLowerCase() !== "k"
        )
          event.stopPropagation();
        const editing = (event.target as HTMLElement).closest(
          "input,textarea,select",
        );
        if (
          event.key === "Escape" &&
          !event.defaultPrevented &&
          !present &&
          !blocked &&
          !review &&
          !rename &&
          !edge &&
          !savedNoteOpen
        ) {
          event.preventDefault();
          onClose();
        }
        if (event.key === "Escape" && present) {
          event.preventDefault();
          void presentation(false);
        }
        if (
          !editing &&
          !present &&
          (event.ctrlKey || event.metaKey) &&
          event.key.toLowerCase() === "z"
        ) {
          event.preventDefault();
          history(event.shiftKey);
        }
        if (
          !editing &&
          !present &&
          event.key === "Delete" &&
          selected.size &&
          !blocked
        ) {
          event.preventDefault();
          setReview({ kind: "nodes", ids: [...selected] });
        }
      }}
    >
      {!present && (
        <header className="desk-header">
          <div>
            <small>ORGANISATION</small>
            <h1>Director’s Desk</h1>
          </div>
          <div>
            <button
              ref={initialFocus}
              disabled={blocked}
              onClick={() => {
                clear();
                setId(null);
              }}
            >
              All canvases
            </button>
            <button disabled={blocked} onClick={onClose}>
              Back to portraits
            </button>
          </div>
        </header>
      )}
      {error && (
        <p className="desk-error" role="alert">
          {error}
        </p>
      )}
      {notice && !present && (
        <p className="desk-notice" role="status">
          {notice}
          <button onClick={() => setNotice("")}>×</button>
        </p>
      )}
      {!loaded && !error && <p role="status">Loading canvases…</p>}
      {loaded && !doc && (
        <main className="desk-directory">
          <h2>Develop a project visually</h2>
          <p>
            Arrange linked portraits, references, notes and palettes on a
            canvas. Portrait names and photos stay connected to your catalogue.
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void run(() => director.save(newBoard(name.trim()), 0));
            }}
          >
            <label>
              Canvas name
              <input
                aria-label="New canvas name"
                value={name}
                maxLength={100}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <button className="primary" disabled={busy || !name.trim()}>
              Create canvas
            </button>
          </form>
          <div className="desk-board-list">
            {boards.map((view) => (
              <article key={view.document.id}>
                <button
                  disabled={busy}
                  onClick={() => {
                    clear();
                    setId(view.document.id);
                  }}
                >
                  <h3>{view.document.name}</h3>
                  <span>
                    {view.document.nodes.length} items ·{" "}
                    {view.document.edges.length} connections
                  </span>
                </button>
                <button
                  disabled={busy}
                  onClick={() => setReview({ kind: "board", view })}
                >
                  Delete canvas
                </button>
              </article>
            ))}
          </div>
        </main>
      )}
      {doc && (
        <>
          {!present && (
            <div className="desk-toolbar">
              <strong>{doc.name}</strong>
              <button disabled={blocked} onClick={() => setRename(true)}>
                Rename
              </button>
              <button
                disabled={blocked}
                onClick={() =>
                  void run(() =>
                    director.save(
                      {
                        ...doc,
                        id: crypto.randomUUID(),
                        name: doc.name.slice(0, 92) + " (copy)",
                      },
                      0,
                    ),
                  )
                }
              >
                Duplicate canvas
              </button>
              <span className="desk-divider" />
              <button
                disabled={blocked || !current!.canUndo}
                onClick={() => history(false)}
              >
                Undo
              </button>
              <button
                disabled={blocked || !current!.canRedo}
                onClick={() => history(true)}
              >
                Redo
              </button>
              <button disabled={blocked} onClick={() => void add("note")}>
                Add note
              </button>
              <button
                disabled={blocked}
                onClick={() => setSavedNoteOpen("copy")}
              >
                Copy saved note
              </button>
              <button
                disabled={blocked}
                onClick={() => setSavedNoteOpen("link")}
              >
                Link to note
              </button>
              <button disabled={blocked} onClick={() => void reference()}>
                Add reference image
              </button>
              <button disabled={blocked} onClick={() => void add("swatch")}>
                Add colour swatch
              </button>
              <button
                disabled={blocked || selected.size === 0}
                onClick={() => {
                  const next = groupNodes(doc, selected);
                  void save(next);
                  clear();
                }}
              >
                Group selection
              </button>
              <button
                disabled={
                  blocked ||
                  !doc.nodes.some(
                    (n) => selected.has(n.id) && n.kind === "group",
                  )
                }
                onClick={() => {
                  const groups = new Set(
                    doc.nodes
                      .filter((n) => selected.has(n.id) && n.kind === "group")
                      .map((n) => n.id),
                  );
                  void save(removeNodes(doc, groups));
                  clear();
                }}
              >
                Ungroup
              </button>
              <button
                aria-pressed={connecting}
                disabled={blocked}
                onClick={() => {
                  setConnecting(!connecting);
                  setInspect(null);
                }}
              >
                Connect items
              </button>
              <button
                disabled={blocked || selected.size !== 1}
                onClick={() => setInspect([...selected][0])}
              >
                Edit selected
              </button>
              <button
                disabled={blocked || selected.size === 0}
                onClick={() => setReview({ kind: "nodes", ids: [...selected] })}
              >
                Remove selected
              </button>
              <label className="desk-background">
                Canvas colour
                <input
                  aria-label="Canvas background"
                  type="color"
                  value={doc.background}
                  disabled={blocked}
                  onChange={(e) =>
                    void save({ ...doc, background: e.target.value })
                  }
                />
              </label>
              <button
                disabled={blocked}
                onClick={() => setFitToken((v) => v + 1)}
              >
                Fit on Screen
              </button>
              <span>{Math.round(zoom * 100)}%</span>
              <button
                disabled={blocked}
                onClick={() => void presentation(true)}
              >
                Present canvas
              </button>
              {(["png", "pdf"] as const).map((format) => (
                <button
                  key={format}
                  disabled={blocked}
                  onClick={() =>
                    void run(async () => {
                      const resolved = hasLinks
                        ? new Map((await notes.load()).map((n) => [n.id, n]))
                        : null;
                      const printable = {
                        ...doc,
                        nodes: doc.nodes.map((n) => ({
                          ...n,
                          ...cardText(n, resolved),
                        })),
                      };
                      const missing = await exportBoard(
                        printable,
                        people,
                        format,
                      );
                      if (missing !== null)
                        setNotice(
                          `Canvas exported${missing ? `; ${missing} unavailable images shown as placeholders` : ""}.`,
                        );
                    })
                  }
                >
                  Export {format.toUpperCase()}
                </button>
              ))}
              <span role="status">
                {busy
                  ? "Saving / working…"
                  : dirty
                    ? "Item edits not applied"
                    : "Saved locally"}
              </span>
            </div>
          )}
          <div className="desk-layout">
            {!present && (
              <aside className="desk-library">
                <h2>Portraits</h2>
                {onRefresh && (
                  <button
                    disabled={blocked}
                    onClick={() =>
                      void run(async () => {
                        await onRefresh();
                      })
                    }
                  >
                    Refresh catalogue
                  </button>
                )}
                <input
                  aria-label="Find catalogue portraits"
                  placeholder="Find a portrait…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                <p>
                  Click to add, or drag onto the canvas. Double-click a canvas
                  portrait to open its profile.
                </p>
                <div className="desk-person-list">
                  {candidates.slice(0, limit).map((person) => (
                    <button
                      key={person.id}
                      disabled={blocked}
                      draggable={!blocked}
                      onDragStart={(e) => {
                        e.dataTransfer.setData(
                          "application/organisation-portrait",
                          person.id,
                        );
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onClick={() => void add("portrait", person.id)}
                    >
                      {person.thumbnailPath ? (
                        <img
                          src={convertFileSrc(person.thumbnailPath)}
                          alt=""
                          loading="lazy"
                          draggable={false}
                          onError={(event) => {
                            event.currentTarget.style.visibility = "hidden";
                          }}
                        />
                      ) : (
                        <span
                          className="desk-library-placeholder"
                          aria-hidden="true"
                        >
                          ◇
                        </span>
                      )}
                      <span>{person.displayName}</span>
                    </button>
                  ))}
                </div>
                {candidates.length > limit && (
                  <button onClick={() => setLimit((v) => v + 40)}>
                    Show more portraits
                  </button>
                )}
                <p>{candidates.length} matching portraits</p>
                <h3>Connections</h3>
                {doc.edges.map((connection, index) => (
                  <button
                    key={connection.id}
                    disabled={blocked}
                    onClick={() => setEdge(connection.id)}
                  >
                    Connection {index + 1}
                    {connection.label ? ` · ${connection.label}` : ""}
                  </button>
                ))}
              </aside>
            )}
            <DeskCanvas
              board={doc}
              sources={sources}
              onNote={onNote}
              people={people}
              busy={blocked}
              present={present}
              connecting={connecting}
              selected={selected}
              onSelected={choose}
              onCommit={async (next) => {
                await save(next);
              }}
              onPortrait={onPortrait}
              onFolder={onFolder}
              onEdge={setEdge}
              onAddPortrait={(pid, x, y) => {
                if (people.some((person) => person.id === pid))
                  void add("portrait", pid, x, y);
              }}
              fitToken={fitToken}
              onZoom={setZoom}
            />
            {!present && selectedNode && (
              <Inspector
                key={`${selectedNode.id}-${current!.revision}`}
                node={selectedNode}
                busy={busy}
                onDirty={() => setDirty(true)}
                onCancel={() => {
                  setDirty(false);
                  setInspect(null);
                }}
                onSave={async (node) => {
                  const positioned =
                    node.kind === "group"
                      ? moveNodes(
                          doc.nodes,
                          new Set([node.id]),
                          node.x - selectedNode.x,
                          node.y - selectedNode.y,
                        )
                      : doc.nodes;
                  if (
                    await save({
                      ...doc,
                      nodes: positioned.map((n) =>
                        n.id === node.id ? node : n,
                      ),
                    })
                  ) {
                    setDirty(false);
                    setInspect(null);
                  }
                }}
              />
            )}
          </div>
          {present && (
            <div className="desk-present-controls">
              <button onClick={() => void presentation(false)}>
                Exit presentation · Esc
              </button>
              <button onClick={() => setFitToken((v) => v + 1)}>
                Fit on Screen
              </button>
            </div>
          )}
        </>
      )}
      {hasLinks && noteError && (
        <p role="alert">
          {noteError}{" "}
          <button onClick={() => retryNotes((n) => n + 1)}>
            Retry loading linked notes
          </button>
        </p>
      )}
      {savedNoteOpen && doc && (
        <SavedNotePicker
          busy={busy}
          mode={savedNoteOpen}
          onClose={() => setSavedNoteOpen(null)}
          onChoose={async (note, text) => {
            const node = {
              ...newNode(
                "note",
                60 + (doc.nodes.length % 4) * 270,
                60 + Math.floor(doc.nodes.length / 4) * 290,
              ),
              title: savedNoteOpen === "link" ? "" : note.title,
              body: savedNoteOpen === "link" ? "" : text,
              ...(savedNoteOpen === "link" ? { noteId: note.id } : {}),
            };
            if (await save({ ...doc, nodes: [...doc.nodes, node] })) {
              if (savedNoteOpen === "link")
                setSources((prev) => new Map(prev).set(note.id, note));
              setSavedNoteOpen(null);
              setSelected(new Set([node.id]));
              setFitToken((value) => value + 1);
            }
          }}
        />
      )}
      {rename && doc && (
        <Modal title="Rename canvas" onClose={() => !busy && setRename(false)}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const value = new FormData(event.currentTarget).get("name");
              if (typeof value === "string")
                void save({ ...doc, name: value.trim() }).then(
                  (ok) => ok && setRename(false),
                );
            }}
          >
            <label>
              Name
              <input
                name="name"
                defaultValue={doc.name}
                required
                maxLength={100}
              />
            </label>
            <button disabled={busy}>Save canvas name</button>
          </form>
        </Modal>
      )}
      {selectedEdge && doc && (
        <Modal title="Connection" onClose={() => !busy && setEdge(null)}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const label = new FormData(event.currentTarget).get("label");
              if (typeof label === "string")
                void save({
                  ...doc,
                  edges: doc.edges.map((e) =>
                    e.id === edge ? { ...e, label } : e,
                  ),
                }).then((ok) => ok && setEdge(null));
            }}
          >
            <label>
              Label
              <input
                name="label"
                aria-label="Connection label"
                defaultValue={selectedEdge.label}
                maxLength={120}
              />
            </label>
            <button disabled={busy}>Save connection</button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setReview({ kind: "edge", id: selectedEdge.id });
                setEdge(null);
              }}
            >
              Remove connection
            </button>
          </form>
        </Modal>
      )}
      {review && (
        <ProtectedDeleteModal
          title={
            review.kind === "board"
              ? "Delete this Director canvas?"
              : "Remove from this canvas?"
          }
          onClose={() => !busy && setReview(null)}
        >
          <p>
            {review.kind === "board"
              ? review.view.document.name
              : review.kind === "nodes"
                ? `${review.ids.length} selected items`
                : "Selected connection"}
          </p>
          {review.kind === "board" && (
            <p>
              This permanently removes this canvas and its history. A verified
              safety backup is created first.
            </p>
          )}
          <p>
            This does not delete catalogue portraits, source images or linked
            folders. Removing a group frame leaves its member items on the
            canvas.
          </p>
          <button
            data-autofocus
            disabled={busy}
            onClick={() => setReview(null)}
          >
            Cancel
          </button>
          <button
            disabled={busy}
            onClick={() => {
              void (async () => {
                let ok = false;
                if (review.kind === "board") {
                  ok = await run(() =>
                    director.remove(
                      review.view.document.id,
                      review.view.revision,
                    ),
                  );
                  if (ok) {
                    setBoards((all) =>
                      all.filter(
                        (v) => v.document.id !== review.view.document.id,
                      ),
                    );
                    if (id === review.view.document.id) setId(null);
                  }
                } else if (doc)
                  ok = await save(
                    review.kind === "nodes"
                      ? removeNodes(doc, new Set(review.ids))
                      : {
                          ...doc,
                          edges: doc.edges.filter((e) => e.id !== review.id),
                        },
                  );
                if (ok) {
                  setReview(null);
                  clear();
                }
              })();
            }}
          >
            {review.kind === "board" ? "Delete canvas" : "Remove from canvas"}
          </button>
        </ProtectedDeleteModal>
      )}
    </section>
  );
}
