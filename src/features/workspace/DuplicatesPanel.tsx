import { userMessage } from "../../services/errors";
import { useContext, useState } from "react";
import type { Portrait } from "../../types/domain";
import { WorkspaceContext } from "./WorkspaceContext";
import { SelectionContext } from "./useSelection";
import { workspaceApi } from "./service";
import { ConfirmAction, Picture, Pages } from "./common";
import type { DuplicateGroup, DuplicateReport } from "./types";
export function DuplicatesPanel({
  people,
  onCompare,
}: {
  people: Portrait[];
  onCompare: () => void;
}) {
  const ws = useContext(WorkspaceContext)!,
    selection = useContext(SelectionContext)!;
  const [similar, setSimilar] = useState(false),
    [scanning, setScanning] = useState(false),
    [report, setReport] = useState<DuplicateReport | null>(null),
    [error, setError] = useState(""),
    [page, setPage] = useState(0),
    [primaries, setPrimaries] = useState<Record<string, string>>({}),
    [review, setReview] = useState<{ keep: string; others: string[] } | null>(
      null,
    ),
    [ignored, setIgnored] = useState(new Set<string>());
  const map = new Map(people.map((p) => [p.id, p]));
  const groups = (report?.groups ?? [])
    .map((g, index) => ({
      ...g,
      key: `${g.kind}-${index}`,
      ids: g.ids.filter((id) => map.has(id)),
    }))
    .filter((g) => g.ids.length > 1 && !ignored.has(g.key));
  const current = Math.min(
    page,
    Math.max(0, Math.ceil(groups.length / 10) - 1),
  );
  function kind(g: DuplicateGroup) {
    return g.kind === "exact"
      ? "Identical image bytes"
      : g.kind === "folder"
        ? "Same folder link"
        : "Visually similar — review carefully";
  }
  return (
    <section aria-label="Duplicate finder">
      <h2>Review possible duplicates</h2>
      <p>
        Only app-managed images and stored folder paths are inspected. Nothing
        is removed automatically.
      </p>
      <div className="tools-actions">
        <label className="tools-check">
          <input
            type="checkbox"
            checked={similar}
            disabled={scanning}
            onChange={(e) => setSimilar(e.target.checked)}
          />
          Also find visually similar images
        </label>
        <button
          disabled={scanning}
          onClick={() => {
            setScanning(true);
            setError("");
            void workspaceApi
              .duplicates(similar)
              .then((r) => {
                setReport(r);
                setPage(0);
                setIgnored(new Set());
              })
              .catch((e) => setError(userMessage(e)))
              .finally(() => setScanning(false));
          }}
        >
          {scanning ? "Scanning managed images…" : "Scan for duplicates"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {report && (
        <p role="status">
          {report.scanned} photos scanned · {report.skipped}{" "}
          unavailable/unsupported photos skipped · {groups.length} groups to
          review. Similarity is a visual hint, not identity recognition.
        </p>
      )}
      {groups.slice(current * 10, current * 10 + 10).map((g) => {
        const primary =
          primaries[g.key] && g.ids.includes(primaries[g.key])
            ? primaries[g.key]
            : g.ids[0];
        return (
          <article className="tools-duplicate-group" key={g.key}>
            <h3>
              {kind(g)} · {g.ids.length} portraits
            </h3>
            <div className="tools-mini-grid">
              {g.ids.slice(0, 20).map((id) => {
                const p = map.get(id)!;
                return (
                  <div key={id}>
                    <Picture path={p.thumbnailPath} name={p.displayName} />
                    <span>{p.displayName}</span>
                  </div>
                );
              })}
            </div>
            {g.ids.length > 20 && (
              <p>Showing the first 20. Compare to browse the full group.</p>
            )}
            <label>
              Keep this portrait when merging
              <select
                aria-label="Keep this portrait when merging"
                value={primary}
                onChange={(e) =>
                  setPrimaries((v) => ({ ...v, [g.key]: e.target.value }))
                }
              >
                {g.ids.map((id) => (
                  <option key={id} value={id}>
                    {map.get(id)!.displayName}
                  </option>
                ))}
              </select>
            </label>
            <div className="tools-actions">
              <button
                onClick={() => {
                  selection.setIds(new Set(g.ids));
                  onCompare();
                }}
              >
                Compare group
              </button>
              <button onClick={() => setIgnored((v) => new Set([...v, g.key]))}>
                Keep all / dismiss this scan result
              </button>
              <button
                disabled={ws.busy}
                onClick={() =>
                  setReview({
                    keep: primary,
                    others: g.ids.filter((id) => id !== primary),
                  })
                }
              >
                Review merge
              </button>
            </div>
          </article>
        );
      })}
      {report && (
        <Pages
          page={current}
          total={groups.length}
          size={10}
          onPage={setPage}
        />
      )}
      {review && (
        <ConfirmAction
          title="Merge these portraits?"
          deleteProtection
          busy={ws.busy}
          onClose={() => setReview(null)}
          onConfirm={() =>
            ws.run({
              kind: "merge",
              keepId: review.keep,
              otherIds: review.others,
            })
          }
        >
          <p>
            Keep <strong>{map.get(review.keep)?.displayName}</strong> and its
            photo, name and folder link. Add the other portraits' collections,
            missing custom fields and notes. Conflicting custom values remain on
            the recoverable originals.
          </p>
          <p>
            {review.others.length} other portraits will move to Recently Deleted
            for 30 days. Their folder paths are also recorded in the kept
            portrait's notes. Undo restores the whole group. Linked folders and
            source files remain untouched.
          </p>
        </ConfirmAction>
      )}
    </section>
  );
}
