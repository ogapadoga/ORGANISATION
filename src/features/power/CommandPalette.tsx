import { convertFileSrc } from "@tauri-apps/api/core";
import { useEffect, useId, useRef, useState } from "react";
import type { Portrait } from "../../types/domain";
import type { Tag } from "../tags/types";
import { Modal } from "../../components/Modal";
import { usePowerContext } from "./PowerContext";
import type { PowerTab } from "./PowerPage";
import {
  loadSearchRecords,
  matchingExcerpt,
  type SearchTarget,
} from "./workspaceSearch";
export function CommandPalette({
  people,
  tags,
  onClose,
  onPortrait,
  onTag,
  onStudio,
  onRoom,
  onReset,
  onTools,
  destinations = [],
  onRecord,
  fieldValues,
}: {
  onRecord?: (target: SearchTarget) => void;
  fieldValues?: Record<string, Record<string, string>>;
  people: Portrait[];
  tags: Tag[];
  onClose: () => void;
  onPortrait: (id: string) => void;
  onTag: (id: string) => void;
  onStudio: (tab: PowerTab, roomId?: string) => void;
  onRoom: () => void;
  onReset: () => void;
  onTools: () => void;
  destinations?: { name: string; run: () => void }[];
}) {
  const power = usePowerContext(),
    [query, setQuery] = useState(""),
    [active, setActive] = useState(0);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [everywhere, setEverywhere] = useState(false);
  const [loaded, setLoaded] = useState<Awaited<
    ReturnType<typeof loadSearchRecords>
  > | null>(null);
  useEffect(() => {
    if (!everywhere) return;
    let current = true;
    void loadSearchRecords().then((result) => {
      if (current) setLoaded(result);
    });
    return () => {
      current = false;
    };
  }, [everywhere]);
  const personNames = new Map(people.map((p) => [p.id, p.displayName]));
  const projectNames = new Map(power?.data.projects.map((p) => [p.id, p.name]));

  const entries: {
    id: string;
    name: string;
    kind: string;
    thumbnail?: string | null;
    text?: string;
    run: () => void;
  }[] = [
    ...destinations.map((entry) => ({
      ...entry,
      id: `page-${entry.name}`,
      kind: "Action",
    })),
    { id: "reset", name: "Reset view", kind: "Action", run: onReset },
    { id: "rooms", name: "Open Room", kind: "Action", run: onRoom },
    {
      id: "tools",
      name: "Catalogue tools / missing folders",
      kind: "Action",
      run: onTools,
    },
    ...(
      [
        { id: "projects", name: "Project workspaces" },
        { id: "smart", name: "Smart Rooms" },
        { id: "inbox", name: "Photo import inbox" },
        { id: "spreadsheet", name: "Spreadsheet import / export" },
        { id: "colour", name: "Visual colour search" },
        { id: "storage", name: "Storage and backup health" },
      ] as const
    ).map((t) => ({
      id: t.id,
      name: t.name,
      kind: "Action",
      run: () => onStudio(t.id),
    })),
    ...tags.map((t) => ({
      id: t.id,
      name: t.name,
      kind: "Collection",
      text: t.description,
      run: () => onTag(t.id),
    })),
    ...(power?.data.projects ?? []).map((p) => ({
      id: p.id,
      name: p.name,
      kind: "Project",
      text: p.notes,
      run: () =>
        everywhere && onRecord
          ? onRecord({ page: "power", tab: "projects", id: p.id })
          : onStudio("projects", p.id),
    })),
    ...(power?.data.smart_rooms ?? []).map((r) => ({
      id: r.id,
      name: r.name,
      kind: "Smart Room",
      run: () =>
        everywhere && onRecord
          ? onRecord({ page: "power", tab: "smart", id: r.id })
          : onStudio("smart", r.id),
    })),
    ...people.map((p) => ({
      id: p.id,
      name: p.displayName,
      kind: "Portrait",
      thumbnail: p.thumbnailPath,
      text: everywhere
        ? [p.notes, ...Object.values(fieldValues?.[p.id] ?? {})].join(" ")
        : undefined,
      run: () =>
        everywhere && onRecord
          ? onRecord({ page: "portraits", id: p.id })
          : onPortrait(p.id),
    })),
    ...(everywhere && onRecord
      ? [
          ...(loaded?.records ?? []).map(({ target, kind, name, text }) => ({
            id: JSON.stringify(target),
            kind,
            name,
            text,
            run: () => onRecord(target),
          })),
          ...(power?.data.project_people ?? [])
            .filter((m) => m.notes.trim())
            .map((m) => ({
              id: JSON.stringify([m.project_id, m.portrait_id]),
              kind: "Project member",
              name: `${personNames.get(m.portrait_id) || "Unnamed portrait"} · ${projectNames.get(m.project_id) || "Untitled project"}`,
              text: m.notes,
              run: () =>
                onRecord({
                  page: "power",
                  tab: "projects",
                  id: m.project_id,
                  memberId: m.portrait_id,
                }),
            })),
        ]
      : []),
  ];
  const needle = query.trim().toLowerCase();
  const rank = (name: string) => {
    const text = name.toLowerCase();
    if (text.startsWith(needle)) return 0;
    if (text.split(/\s+/).some((word) => word.startsWith(needle))) return 1;
    return text.includes(needle) ? 2 : 3;
  };
  const ranked = entries
    .flatMap((entry) => {
      if (everywhere && entry.kind === "Action") return [];
      const nameRank = rank(entry.name);
      const excerpt =
        everywhere && entry.text ? matchingExcerpt(entry.text, needle) : "";
      return nameRank < 3 || excerpt
        ? [{ ...entry, rank: nameRank, excerpt }]
        : [];
    })
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 40);
  // Keep the best-ranked category first and preserve name ranking within each group.
  const kinds = [...new Set(ranked.map((entry) => entry.kind))];
  const matches = kinds.flatMap((kind) =>
    ranked.filter((entry) => entry.kind === kind),
  );
  const index = Math.min(active, Math.max(0, matches.length - 1));
  const headings: Record<string, string> = {
    Action: "Actions",
    Note: "Notes",
    Board: "Boards",
    Canvas: "Director’s Desk canvases",
    "Desk card": "Director’s Desk cards",
    Feedback: "Feedback",
    "Project member": "Project members",
    Collection: "Collections",
    Project: "Projects",
    "Smart Room": "Smart Rooms",
    Portrait: "Portraits",
  };
  const activeId = matches.length ? `${listId}-option-${index}` : undefined;
  useEffect(() => {
    if (activeId)
      document.getElementById(activeId)?.scrollIntoView?.({ block: "nearest" });
  }, [activeId, query]);
  const choose = (run: () => void) => {
    onClose();
    run();
  };
  return (
    <Modal
      title="Quick search and commands"
      className="command-palette"
      onClose={onClose}
    >
      <input
        ref={input}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            setActive(
              Math.max(
                0,
                Math.min(
                  matches.length - 1,
                  index + (e.key === "ArrowDown" ? 1 : -1),
                ),
              ),
            );
          }
          if (e.key === "Enter" && matches[index]) {
            e.preventDefault();
            choose(matches[index].run);
          }
        }}
        autoFocus
        data-autofocus
        className="power-command-input"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={activeId}
        aria-label={
          everywhere ? "Search workspace" : "Search commands and portraits"
        }
        placeholder={
          everywhere
            ? "Search names, notes and workspace content…"
            : "Find a portrait, Room or action…"
        }
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
      />
      {onRecord && (
        <button
          type="button"
          aria-pressed={everywhere}
          onClick={() => {
            setEverywhere(!everywhere);
            setLoaded(null);
            setActive(0);
            input.current?.focus();
          }}
        >
          Search everywhere
        </button>
      )}
      {everywhere && !loaded && <p role="status">Searching workspace…</p>}
      {everywhere && !!loaded?.unavailable.length && (
        <p role="status">Could not search {loaded.unavailable.join(", ")}.</p>
      )}
      <div
        id={listId}
        className="power-command-results"
        role="listbox"
        aria-label="Search results"
      >
        {kinds.map((kind) => (
          <div
            className="power-command-group"
            key={kind}
            role="group"
            aria-label={headings[kind]}
          >
            <h3 aria-hidden="true">{headings[kind]}</h3>
            {matches.map((entry, i) =>
              entry.kind !== kind ? null : (
                <div
                  key={`${entry.kind}-${entry.id}`}
                  id={`${listId}-option-${i}`}
                  role="option"
                  aria-selected={i === index}
                  className={i === index ? "power-command-active" : undefined}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => choose(entry.run)}
                >
                  {kind === "Portrait" &&
                    (entry.thumbnail ? (
                      <img
                        className="power-command-thumbnail"
                        src={convertFileSrc(entry.thumbnail)}
                        alt=""
                      />
                    ) : (
                      <span
                        className="power-command-thumbnail power-command-initial"
                        aria-hidden="true"
                      >
                        {entry.name.slice(0, 1)}
                      </span>
                    ))}
                  <span>
                    {entry.name}
                    {entry.excerpt && (
                      <>
                        <br />
                        <small>{entry.excerpt}</small>
                      </>
                    )}
                  </span>
                </div>
              ),
            )}
          </div>
        ))}
      </div>
      {!matches.length && (!everywhere || loaded) && (
        <p role="status" className="power-command-empty">
          {everywhere
            ? "No workspace matches. Try another name or phrase."
            : "No matches. Try another name or action."}
        </p>
      )}
      <p className="power-hint">
        ↑ ↓ choose · Enter open · Escape close · showing up to 40 matches
      </p>
    </Modal>
  );
}
