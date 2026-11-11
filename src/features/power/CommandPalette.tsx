import { useState } from "react";
import type { Portrait } from "../../types/domain";
import type { Tag } from "../tags/types";
import { Modal } from "../../components/Modal";
import { usePowerContext } from "./PowerContext";
import type { PowerTab } from "./PowerPage";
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
}: {
  people: Portrait[];
  tags: Tag[];
  onClose: () => void;
  onPortrait: (id: string) => void;
  onTag: (id: string) => void;
  onStudio: (tab: PowerTab, roomId?: string) => void;
  onRoom: () => void;
  onReset: () => void;
  onTools: () => void;
}) {
  const power = usePowerContext(),
    [query, setQuery] = useState(""),
    [active, setActive] = useState(0);
  const entries = [
    { id: "reset", name: "Action · Reset view", run: onReset },
    { id: "rooms", name: "Action · Open Room", run: onRoom },
    {
      id: "tools",
      name: "Action · Catalogue tools / missing folders",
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
      name: `Action · ${t.name}`,
      run: () => onStudio(t.id),
    })),
    ...tags.map((t) => ({
      id: t.id,
      name: `Collection · ${t.name}`,
      run: () => onTag(t.id),
    })),
    ...(power?.data.projects ?? []).map((p) => ({
      id: p.id,
      name: `Project · ${p.name}`,
      run: () => onStudio("projects", p.id),
    })),
    ...(power?.data.smart_rooms ?? []).map((r) => ({
      id: r.id,
      name: `Smart Room · ${r.name}`,
      run: () => onStudio("smart", r.id),
    })),
    ...people.map((p) => ({
      id: p.id,
      name: `Portrait · ${p.displayName}`,
      run: () => onPortrait(p.id),
    })),
  ];
  const matches = entries
      .filter((e) => e.name.toLowerCase().includes(query.toLowerCase()))
      .slice(0, 40),
    index = Math.min(active, Math.max(0, matches.length - 1));
  const choose = (run: () => void) => {
    onClose();
    run();
  };
  return (
    <Modal
      title="Quick search and commands"
      onClose={onClose}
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
    >
      <input
        autoFocus
        className="power-command-input"
        aria-label="Search commands and portraits"
        placeholder="Find a portrait, Room or action…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
      />
      <div className="power-command-results">
        {matches.map((entry, i) => (
          <button
            key={entry.id}
            aria-current={i === index ? "true" : undefined}
            style={i === index ? { outline: "2px solid #8296b5" } : undefined}
            onClick={() => choose(entry.run)}
          >
            {entry.name}
          </button>
        ))}
      </div>
      <p className="power-hint">
        ↑ ↓ choose · Enter open · Escape close · showing up to 40 matches
      </p>
    </Modal>
  );
}
