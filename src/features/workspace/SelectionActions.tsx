import { useContext, useEffect, useRef, useState } from "react";
import type { Portrait, Section } from "../../types/domain";
import { SelectionContext } from "./useSelection";
import { WorkspaceContext } from "./WorkspaceContext";
import { ProjectSelectionActions } from "./ProjectSelectionActions";
import { ConfirmAction } from "./common";
import "./selection-actions.css";

export function SelectionActions({
  sections,
  people,
  active,
  onOpenProject,
}: {
  sections: Section[];
  people: Portrait[];
  active: boolean;
  onOpenProject?: (id: string) => void;
}) {
  const selection = useContext(SelectionContext)!;
  const workspace = useContext(WorkspaceContext)!;
  const [destination, setDestination] = useState("");
  const [deleting, setDeleting] = useState<string[] | null>(null);
  const current = useRef({ selection, active, busy: workspace.busy });
  current.current = { selection, active, busy: workspace.busy };
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      const { selection: s, active, busy } = current.current;
      if (
        !active ||
        busy ||
        !s.enabled ||
        !s.ids.size ||
        event.key !== "Delete" ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        document.querySelector("dialog[open],.menu-backdrop") ||
        (event.target instanceof Element &&
          event.target.closest(
            'input,textarea,select,[contenteditable="true"]',
          ))
      )
        return;
      event.preventDefault();
      setDeleting([...s.ids]);
    };
    // Context-menu actions share the same frozen confirmation and recovery path.
    const request = () => {
      const { selection: s, active, busy } = current.current;
      if (active && !busy && s.enabled && s.ids.size) setDeleting([...s.ids]);
    };
    document.addEventListener("keydown", key);
    window.addEventListener("organisation:delete-selection", request);
    return () => {
      document.removeEventListener("keydown", key);
      window.removeEventListener("organisation:delete-selection", request);
    };
  }, []);
  return (
    <>
      {active && selection.enabled && (
        <div
          className="selection-actions"
          role="region"
          aria-label="Selected portraits"
        >
          <strong>{selection.ids.size} selected</strong>
          <span className="selection-help">
            Drag empty space to select · drag selected photos to move
          </span>
          <select
            aria-label="Move selected portraits to category"
            value={destination}
            onChange={(event) => setDestination(event.target.value)}
            disabled={workspace.busy}
          >
            <option value="">Move to…</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button
            disabled={!destination || !selection.ids.size || workspace.busy}
            onClick={() =>
              void workspace.run({
                kind: "move",
                ids: selection.dragIds([...selection.ids][0]),
                sectionId: destination,
                beforeId: null,
              })
            }
          >
            Move selected
          </button>
          {onOpenProject && (
            <ProjectSelectionActions
              selection={selection}
              busy={workspace.busy}
              onOpen={onOpenProject}
            />
          )}
          <button
            className="danger"
            disabled={!selection.ids.size || workspace.busy}
            onClick={() => setDeleting([...selection.ids])}
          >
            Delete selected
          </button>
          <button
            disabled={workspace.busy}
            onClick={() => {
              selection.setIds(new Set());
              selection.setEnabled(false);
            }}
          >
            Done
          </button>
        </div>
      )}
      {deleting && (
        <ConfirmAction
          deleteProtection
          title={`Delete ${deleting.length} selected portraits?`}
          danger
          busy={workspace.busy}
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            const ok = await workspace.run({ kind: "trash", ids: deleting });
            if (ok) selection.setIds(new Set());
            return ok;
          }}
        >
          <p>
            Move {deleting.length} portraits to Recently Deleted. You can
            restore them for 30 days, or press Ctrl+Z to undo this entire
            deletion.
          </p>
          <p>Linked folders and original source files stay untouched.</p>
          <ul>
            {deleting.slice(0, 5).map((id) => (
              <li key={id}>
                {people.find((p) => p.id === id)?.displayName ?? "Portrait"}
              </li>
            ))}
          </ul>
          {deleting.length > 5 && <p>…and {deleting.length - 5} more.</p>}
        </ConfirmAction>
      )}
    </>
  );
}
