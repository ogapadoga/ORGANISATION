import { useState } from "react";
import { Modal } from "../../components/Modal";
import { usePowerContext } from "../power/PowerContext";
import type { SelectionController } from "./useSelection";

export function ProjectSelectionActions({
  selection,
  busy,
  onOpen,
}: {
  selection: SelectionController;
  busy: boolean;
  onOpen: (projectId: string) => void;
}) {
  const power = usePowerContext()!;
  const [request, setRequest] = useState<{
    ids: string[];
    mode: "existing" | "new";
    projectId: string;
  } | null>(null);
  const [name, setName] = useState("");
  const blocked = busy || power.busy;
  function start(mode: "existing" | "new") {
    const first = selection.ids.values().next().value;
    if (!first) return;
    setName("");
    setRequest({
      mode,
      ids: selection.dragIds(first),
      projectId:
        mode === "new"
          ? crypto.randomUUID()
          : (power.data.projects[0]?.id ?? ""),
    });
  }
  const existing = request?.mode === "existing";
  return (
    <>
      <button
        type="button"
        disabled={blocked || !selection.ids.size || !power.data.projects.length}
        onClick={() => start("existing")}
      >
        Add to existing project
      </button>
      <button
        type="button"
        disabled={blocked || !selection.ids.size}
        onClick={() => start("new")}
      >
        Create project from selection
      </button>
      {request && (
        <Modal
          title={
            existing
              ? "Add to existing project"
              : "Create project from selection"
          }
          onClose={() => {
            if (!blocked) setRequest(null);
          }}
        >
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (blocked) return;
              const ok = await power.run({
                kind: "appendProjectSelection",
                projectId: request.projectId,
                newName: existing ? null : name.trim(),
                ids: request.ids,
              });
              if (ok) {
                setRequest(null);
                onOpen(request.projectId);
              }
            }}
          >
            <p>
              {request.ids.length} selected{" "}
              {request.ids.length === 1 ? "portrait" : "portraits"}
              {existing
                ? ". Existing members keep their position and project details."
                : "."}
            </p>
            {existing ? (
              <label>
                Project
                <select
                  required
                  disabled={blocked}
                  value={request.projectId}
                  onChange={(e) =>
                    setRequest({ ...request, projectId: e.target.value })
                  }
                >
                  {power.data.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label>
                Project name
                <input
                  required
                  maxLength={120}
                  disabled={blocked}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            {power.error && <p role="alert">{power.error}</p>}
            <div className="dialog-footer">
              <button
                type="button"
                disabled={blocked}
                onClick={() => setRequest(null)}
              >
                Cancel
              </button>
              <button
                className="primary"
                disabled={
                  blocked ||
                  (existing
                    ? !power.data.projects.some(
                        (p) => p.id === request.projectId,
                      )
                    : !name.trim())
                }
              >
                {existing ? "Add to project" : "Create project"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
