import { useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { Portrait } from "../../types/domain";
import { Modal } from "../../components/Modal";
import {
  FolderLinkCue,
  unlinkedFolderBorder,
} from "../../components/FolderLinkCue";
import { useHasFolderLink } from "./PowerContext";
function RosterPhoto({ portrait: p }: { portrait: Portrait }) {
  const unlinked = !useHasFolderLink(p);
  return (
    <div
      className="power-roster-photo"
      data-folder-unlinked={unlinked || undefined}
      title={unlinked ? "No linked folder" : undefined}
      style={unlinked ? unlinkedFolderBorder : undefined}
    >
      {p.thumbnailPath ? (
        <img
          src={convertFileSrc(p.thumbnailPath)}
          alt={p.displayName}
          loading="lazy"
        />
      ) : (
        <span className="power-placeholder">No photo</span>
      )}
      {unlinked && <FolderLinkCue />}
    </div>
  );
}
export function PowerRoster({
  people,
  onProfile,
  onMove,
  onEditMember,
}: {
  people: Portrait[];
  onProfile: (id: string) => void;
  onEditMember?: (id: string) => void;
  onMove?: (id: string, direction: number) => void;
}) {
  const [page, setPage] = useState(0);
  const last = Math.max(0, Math.ceil(people.length / 40) - 1),
    current = Math.min(page, last);
  return (
    <>
      <div className="power-row">
        <strong>{people.length} portraits</strong>
        <button disabled={!current} onClick={() => setPage(current - 1)}>
          Previous page
        </button>
        <span>
          {current + 1} / {last + 1}
        </span>
        <button disabled={current >= last} onClick={() => setPage(current + 1)}>
          Next page
        </button>
      </div>
      <div className="power-tiles">
        {people.slice(current * 40, current * 40 + 40).map((p) => (
          <article key={p.id}>
            <button
              onClick={() => onProfile(p.id)}
              aria-label={`Profile ${p.displayName}`}
            >
              <RosterPhoto portrait={p} />
            </button>
            <h3>{p.displayName}</h3>
            {onEditMember && (
              <button
                aria-label={`Edit project details for ${p.displayName}`}
                onClick={() => onEditMember(p.id)}
              >
                Edit project details
              </button>
            )}
            {onMove && (
              <div className="power-row">
                <button
                  onClick={() => onMove(p.id, -1)}
                  aria-label={`Move ${p.displayName} earlier`}
                >
                  ←
                </button>
                <button
                  onClick={() => onMove(p.id, 1)}
                  aria-label={`Move ${p.displayName} later`}
                >
                  →
                </button>
              </div>
            )}
          </article>
        ))}
      </div>
    </>
  );
}
export function MembershipPicker({
  people,
  initial,
  onClose,
  onSave,
  busy,
}: {
  people: Portrait[];
  initial: string[];
  onClose: () => void;
  onSave: (ids: string[]) => Promise<boolean>;
  busy: boolean;
}) {
  const [ids, setIds] = useState(new Set(initial)),
    [query, setQuery] = useState(""),
    [page, setPage] = useState(0);
  const shown = people.filter((p) =>
      `${p.displayName} ${p.notes}`.toLowerCase().includes(query.toLowerCase()),
    ),
    last = Math.max(0, Math.ceil(shown.length / 50) - 1),
    current = Math.min(page, last);
  return (
    <Modal title="Project portraits" onClose={onClose}>
      <p>
        Choose the shared portraits for this project. Removing membership keeps
        the catalogue portrait.
      </p>
      <input
        aria-label="Search project candidates"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setPage(0);
        }}
      />
      <div className="power-row">
        <button
          onClick={() => setIds(new Set([...ids, ...shown.map((p) => p.id)]))}
        >
          Select all matches
        </button>
        <button
          onClick={() =>
            setIds(
              new Set([...ids].filter((id) => !shown.some((p) => p.id === id))),
            )
          }
        >
          Clear matches
        </button>
        <span>{ids.size} selected</span>
      </div>
      <div className="power-list">
        {shown.slice(current * 50, current * 50 + 50).map((p) => (
          <label key={p.id}>
            <input
              type="checkbox"
              checked={ids.has(p.id)}
              onChange={(e) => {
                const next = new Set(ids);
                if (e.target.checked) next.add(p.id);
                else next.delete(p.id);
                setIds(next);
              }}
            />
            {p.displayName}
          </label>
        ))}
      </div>
      <div className="power-row">
        <button disabled={!current} onClick={() => setPage(current - 1)}>
          Previous
        </button>
        <span>
          {current + 1}/{last + 1}
        </span>
        <button disabled={current >= last} onClick={() => setPage(current + 1)}>
          Next
        </button>
        <button
          disabled={busy}
          onClick={() => {
            void onSave([...ids]).then((ok) => {
              if (ok) onClose();
            });
          }}
        >
          Save {ids.size} project portraits
        </button>
        <button onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}
