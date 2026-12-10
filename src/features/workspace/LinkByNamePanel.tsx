import { useContext, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { userMessage } from "../../services/errors";
import { WorkspaceContext } from "./WorkspaceContext";
import { workspaceApi } from "./service";
import { ConfirmAction, Pages } from "./common";
import type { LinkChange, NameMatchReport } from "./types";

const LIST_LIMIT = 200;

/** "1 portrait" / "2 portraits". */
const count = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** Portraits that have no folder yet; these are ticked by default. */
const unlinkedIds = (changes: LinkChange[]) =>
  new Set(changes.filter((c) => !c.previous).map((c) => c.id));

function NameList({ title, names }: { title: string; names: string[] }) {
  if (!names.length) return null;
  const more = names.length - LIST_LIMIT;
  return (
    <details>
      <summary>
        {title} ({names.length})
      </summary>
      <p>
        {names.slice(0, LIST_LIMIT).join(", ")}
        {more > 0 ? ` and ${more} more` : ""}
      </p>
    </details>
  );
}

/** Links each portrait to the subfolder of a chosen parent folder with the same name. */
export function LinkByNamePanel({
  busy,
  onLinked,
}: {
  busy: boolean;
  /** Called after links are saved, so checked folder statuses can be cleared. */
  onLinked: () => void;
}) {
  const ws = useContext(WorkspaceContext)!;
  const [parent, setParent] = useState(""),
    [report, setReport] = useState<NameMatchReport | null>(null),
    [chosen, setChosen] = useState(new Set<string>()),
    [page, setPage] = useState(0),
    [loading, setLoading] = useState(false),
    [review, setReview] = useState(false),
    [error, setError] = useState("");

  async function choose() {
    setError("");
    try {
      const path = await open({
        directory: true,
        multiple: false,
        title: "Choose the folder that holds your portrait folders",
      });
      if (typeof path !== "string") return;
      setParent(path);
      setLoading(true);
      setReport(null);
      const found = await workspaceApi.folderNames(path);
      setReport(found);
      setPage(0);
      setChosen(unlinkedIds(found.changes));
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setLoading(false);
    }
  }

  const toggle = (id: string, on: boolean) =>
    setChosen((v) => {
      const next = new Set(v);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const changes = report?.changes ?? [];
  const relinks = changes.filter((c) => c.previous).length;

  return (
    <>
      <h3>Link folders by name</h3>
      <p>
        Choose the folder that holds one subfolder per person. Each portrait is
        matched to the subfolder with the same name; capital letters and extra
        spaces are ignored. Nothing changes until you confirm, and no folders or
        files are moved or modified.
      </p>
      <div className="tools-actions">
        <button disabled={loading || busy} onClick={() => void choose()}>
          {loading ? "Matching names…" : "Choose parent folder…"}
        </button>
        {parent && <span className="tools-path">{parent}</span>}
      </div>
      {report && (
        <>
          <p role="status">
            {count(changes.length, "portrait", "portraits")} can be linked
            {relinks
              ? ` (${relinks} ${relinks === 1 ? "already has" : "already have"} a different folder)`
              : ""}{" "}
            · {report.already} already linked to their folder ·{" "}
            {report.unmatched.length} without a matching folder
            {report.ambiguous.length
              ? ` · ${report.ambiguous.length} skipped because the name is not unique`
              : ""}
            {report.unreadable.length
              ? ` · ${count(report.unreadable.length, "folder", "folders")} skipped because of unsupported characters in the name`
              : ""}
          </p>
          {relinks > 0 && (
            <p>
              Portraits that already have a different folder are not selected.
              Tick them to replace their current link.
            </p>
          )}
          {changes.length > 0 && (
            <>
              <div className="tools-actions">
                <button
                  onClick={() => setChosen(new Set(changes.map((c) => c.id)))}
                >
                  Select all
                </button>
                <button onClick={() => setChosen(unlinkedIds(changes))}>
                  Only portraits without a folder
                </button>
                <button onClick={() => setChosen(new Set())}>
                  Select none
                </button>
              </div>
              <div className="tools-table-wrap tools-repair-preview">
                <table>
                  <thead>
                    <tr>
                      <th>Select</th>
                      <th>Portrait</th>
                      <th>Current folder</th>
                      <th>New folder</th>
                    </tr>
                  </thead>
                  <tbody>
                    {changes.slice(page * 100, page * 100 + 100).map((c) => (
                      <tr key={c.id}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Link ${c.name}`}
                            checked={chosen.has(c.id)}
                            onChange={(e) => toggle(c.id, e.target.checked)}
                          />
                        </td>
                        <td>{c.name}</td>
                        <td className="tools-path">{c.previous ?? "None"}</td>
                        <td className="tools-path">{c.path}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pages page={page} total={changes.length} onPage={setPage} />
              <button
                className="primary"
                disabled={!chosen.size || ws.busy || busy}
                onClick={() => setReview(true)}
              >
                Link {count(chosen.size, "selected folder", "selected folders")}
              </button>
            </>
          )}
          <NameList
            title="Skipped: the name matches more than one folder or portrait"
            names={report.ambiguous}
          />
          <NameList
            title="Portraits without a matching folder"
            names={report.unmatched}
          />
          <NameList
            title="Folders without a matching portrait"
            names={report.unused}
          />
          <NameList
            title="Skipped: the folder name has characters Windows cannot pass on safely. Rename the folder and choose the parent again"
            names={report.unreadable}
          />
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {review && report && (
        <ConfirmAction
          title="Link the selected folders?"
          busy={ws.busy}
          onClose={() => setReview(false)}
          onConfirm={() =>
            ws
              .run({
                kind: "linkByName",
                changes: changes.filter((c) => chosen.has(c.id)),
              })
              .then((ok) => {
                if (ok) {
                  setReport(null);
                  onLinked();
                }
                return ok;
              })
          }
        >
          <p>
            {count(chosen.size, "portrait", "portraits")} will be linked to the
            folders in your preview. No folders or files will be moved or
            modified. Undo restores all previous links together.
          </p>
        </ConfirmAction>
      )}
    </>
  );
}
