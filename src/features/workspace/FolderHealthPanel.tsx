import { userMessage } from "../../services/errors";
import { useContext, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { Portrait } from "../../types/domain";
import { WorkspaceContext } from "./WorkspaceContext";
import { workspaceApi } from "./service";
import { ConfirmAction, Pages } from "./common";
import type { LinkChange } from "./types";
import { LinkByNamePanel } from "./LinkByNamePanel";
export const folderLabels: Record<string, string> = {
  available: "Available",
  missing: "Missing folder",
  drive_unavailable: "Drive disconnected",
  permission_denied: "Permission denied",
  not_directory: "Path is a file",
  unknown: "Not checked / timed out",
};
const linkKinds = {
  portrait: "Primary portrait folder",
  secondary: "Additional portrait folder",
  board: "Board folder",
};
const repairKey = (change: LinkChange) => change.kind + ":" + change.id;
export function FolderHealthPanel({
  people,
  onRefresh,
}: {
  people: Portrait[];
  onRefresh: () => Promise<unknown>;
}) {
  const ws = useContext(WorkspaceContext)!;
  const [query, setQuery] = useState(""),
    [status, setStatus] = useState("all"),
    [page, setPage] = useState(0),
    [previewPage, setPreviewPage] = useState(0),
    [checking, setChecking] = useState(false),
    [progress, setProgress] = useState({ done: 0, total: 0 }),
    [statuses, setStatuses] = useState<Record<string, string>>({}),
    [oldRoot, setOldRoot] = useState(""),
    [newRoot, setNewRoot] = useState(""),
    [preview, setPreview] = useState<LinkChange[] | null>(null),
    [chosen, setChosen] = useState(new Set<string>()),
    [review, setReview] = useState(false),
    [error, setError] = useState(""),
    [previewing, setPreviewing] = useState(false);
  const mounted = useRef(true),
    cancel = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      cancel.current = true;
    };
  }, []);
  const linked = people.filter((p) => p.linkedFolderPath),
    shown = linked.filter(
      (p) =>
        (status === "all" ||
          (statuses[p.id] ?? p.lastFolderStatus ?? "unknown") === status) &&
        `${p.displayName}\n${p.linkedFolderPath}`
          .toLocaleLowerCase()
          .includes(query.toLocaleLowerCase()),
    );
  const current = Math.min(
    page,
    Math.max(0, Math.ceil(shown.length / 100) - 1),
  );
  async function scan() {
    setChecking(true);
    setError("");
    cancel.current = false;
    let index = 0,
      done = 0,
      failed = 0;
    const queue = [...shown];
    setProgress({ done: 0, total: queue.length });
    async function worker() {
      while (index < queue.length && !cancel.current) {
        const p = queue[index++];
        try {
          const info = await invoke<{ status: string }>("refresh_folder", {
            id: p.id,
          });
          if (mounted.current)
            setStatuses((v) => ({ ...v, [p.id]: info.status }));
        } catch (e) {
          failed++;
          if (mounted.current) setError(userMessage(e));
        }
        done++;
        if (mounted.current) setProgress({ done, total: queue.length });
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(4, queue.length) }, () => worker()),
    );
    if (mounted.current) {
      try {
        await onRefresh();
      } catch (e) {
        setError(userMessage(e));
      }
      setChecking(false);
      if (failed)
        setError(
          `${failed} links could not be checked. Existing paths were preserved.`,
        );
    }
  }
  return (
    <section aria-label="Folder link health">
      <h2>Folder links</h2>
      <p>
        {linked.length} linked · {people.length - linked.length} without a
        folder. Checks never move, rename or delete folders.
      </p>
      <div className="tools-form-grid">
        <label>
          Find name or path
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
        </label>
        <label>
          Status
          <select
            aria-label="Status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(0);
            }}
          >
            <option value="all">All linked folders</option>
            {Object.entries(folderLabels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="tools-actions">
        <button
          disabled={checking || !shown.length}
          onClick={() => void scan()}
        >
          Check {shown.length} shown links
        </button>
        {checking && (
          <>
            <span role="status">
              Checking {progress.done} / {progress.total}
            </span>
            <button
              onClick={() => {
                cancel.current = true;
              }}
            >
              Stop checking
            </button>
          </>
        )}
      </div>
      <div className="tools-table-wrap">
        <table>
          <thead>
            <tr>
              <th>Portrait</th>
              <th>Folder</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {shown.slice(current * 100, current * 100 + 100).map((p) => (
              <tr key={p.id}>
                <td>{p.displayName}</td>
                <td className="tools-path">{p.linkedFolderPath}</td>
                <td>
                  {folderLabels[
                    statuses[p.id] ?? p.lastFolderStatus ?? "unknown"
                  ] ?? "Not checked"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pages total={shown.length} page={current} onPage={setPage} />
      <LinkByNamePanel busy={checking} onLinked={() => setStatuses({})} />
      <h3>Repair a moved parent folder or drive</h3>
      <p>
        Enter the old root and choose its replacement. Preview and select the
        exact links before applying.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setPreviewing(true);
          setError("");
          void workspaceApi
            .repairPreview(oldRoot, newRoot)
            .then((rows) => {
              setPreview(rows);
              setPreviewPage(0);
              setChosen(new Set(rows.map(repairKey)));
            })
            .catch((e) => setError(userMessage(e)))
            .finally(() => setPreviewing(false));
        }}
      >
        <div className="tools-form-grid">
          <label>
            Old folder root
            <input
              disabled={previewing}
              value={oldRoot}
              onChange={(e) => {
                setOldRoot(e.target.value);
                setPreview(null);
              }}
              placeholder="D:\People"
            />
          </label>
          <label>
            New folder root
            <input
              disabled={previewing}
              value={newRoot}
              onChange={(e) => {
                setNewRoot(e.target.value);
                setPreview(null);
              }}
              placeholder="E:\People"
            />
          </label>
        </div>
        <div className="tools-actions">
          <button
            type="button"
            disabled={previewing}
            onClick={() => {
              void open({
                directory: true,
                multiple: false,
                title: "Choose replacement parent folder",
              })
                .then((path) => {
                  if (typeof path === "string") {
                    setNewRoot(path);
                    setPreview(null);
                  }
                })
                .catch((e) => setError(userMessage(e)));
            }}
          >
            Choose new root…
          </button>
          <button disabled={!oldRoot || !newRoot || previewing} type="submit">
            {previewing ? "Preparing…" : "Preview repair"}
          </button>
        </div>
      </form>
      {preview && (
        <>
          <p>
            {preview.length} proposed links. Preview does not change records.
            Unavailable destinations can be stored and checked afterwards.
          </p>
          <div className="tools-table-wrap tools-repair-preview">
            <table>
              <thead>
                <tr>
                  <th>Select</th>
                  <th>Link type</th>
                  <th>Name</th>
                  <th>Previous link</th>
                  <th>Proposed link</th>
                </tr>
              </thead>
              <tbody>
                {preview
                  .slice(previewPage * 100, previewPage * 100 + 100)
                  .map((c) => (
                    <tr key={repairKey(c)}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Repair ${c.name} (${linkKinds[c.kind]})`}
                          checked={chosen.has(repairKey(c))}
                          onChange={(e) =>
                            setChosen((v) => {
                              const next = new Set(v);
                              if (e.target.checked) next.add(repairKey(c));
                              else next.delete(repairKey(c));
                              return next;
                            })
                          }
                        />
                      </td>
                      <td>{linkKinds[c.kind]}</td>
                      <td>{c.name}</td>
                      <td className="tools-path">{c.previous}</td>
                      <td className="tools-path">{c.path}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <Pages
            page={previewPage}
            total={preview.length}
            onPage={setPreviewPage}
          />
          <button
            className="primary"
            disabled={!chosen.size || ws.busy || checking}
            onClick={() => setReview(true)}
          >
            Review {chosen.size} selected repairs
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {review && preview && (
        <ConfirmAction
          title="Apply selected folder link repairs?"
          busy={ws.busy}
          onClose={() => setReview(false)}
          onConfirm={() =>
            ws
              .run({
                kind: "repairLinks",
                changes: preview.filter((c) => chosen.has(repairKey(c))),
              })
              .then((ok) => {
                if (ok) {
                  setStatuses({});
                  setPreview(null);
                }
                return ok;
              })
          }
        >
          <p>
            {chosen.size} stored folder links will change to the paths in your
            preview. No folders or files will be moved or modified. Undo
            restores all previous links together.
          </p>
        </ConfirmAction>
      )}
    </section>
  );
}
