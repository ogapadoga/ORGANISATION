import { userMessage } from "../../services/errors";
import { useContext, useEffect, useRef, useState } from "react";
import type { Portrait } from "../../types/domain";
import { SelectionContext } from "./useSelection";
import { WorkspaceContext } from "./WorkspaceContext";
import { workspaceApi } from "./service";
import { Picture } from "./common";
export function ComparePanel({
  people,
  onSelect,
}: {
  people: Portrait[];
  onSelect: () => void;
}) {
  const ws = useContext(WorkspaceContext)!,
    selection = useContext(SelectionContext)!;
  const [source, setSource] = useState<"selected" | "shortlist">(
      selection.ids.size ? "selected" : "shortlist",
    ),
    [count, setCount] = useState(2),
    [index, setIndex] = useState(0),
    [photos, setPhotos] = useState<Record<string, string | null>>({}),
    [error, setError] = useState("");
  const panel = useRef<HTMLElement>(null);
  const ids = source === "shortlist" ? ws.data.shortlist : [...selection.ids];
  const map = new Map(people.map((p) => [p.id, p])),
    available = ids.map((id) => map.get(id)).filter((p): p is Portrait => !!p);
  const start = Math.max(
      0,
      Math.min(index, Math.max(0, available.length - count)),
    ),
    shown = available.slice(start, start + count),
    key = shown.map((p) => p.id).join(",");
  useEffect(() => {
    let active = true;
    setError("");
    const requested = key ? key.split(",") : [];
    if (requested.length)
      void workspaceApi
        .photoSources(requested, true)
        .then((rows) => {
          if (active)
            setPhotos(Object.fromEntries(rows.map((r) => [r.id, r.path])));
        })
        .catch((e) => {
          if (active) setError(userMessage(e));
        });
    return () => {
      active = false;
    };
  }, [key]);
  return (
    <section
      aria-label="Comparison and shortlist"
      ref={panel}
      tabIndex={0}
      onKeyDown={(e) => {
        if (
          e.target instanceof Element &&
          e.target.closest("input,select,textarea")
        )
          return;
        if (e.key === "ArrowRight") {
          e.preventDefault();
          setIndex(Math.min(start + 1, Math.max(0, available.length - count)));
        }
        if (e.key === "ArrowLeft") {
          e.preventDefault();
          setIndex(Math.max(0, start - 1));
        }
      }}
    >
      <h2>Compare and shortlist</h2>
      <p>
        Browse two to four portraits side by side. Use the arrow buttons or
        focus this panel and press Left / Right.
      </p>
      <div className="tools-actions">
        <label>
          Source
          <select
            aria-label="Source"
            value={source}
            onChange={(e) => {
              setSource(e.target.value as typeof source);
              setIndex(0);
            }}
          >
            <option value="selected">
              Current selection ({selection.ids.size})
            </option>
            <option value="shortlist">
              Saved shortlist ({ws.data.shortlist.length})
            </option>
          </select>
        </label>
        <label>
          Side-by-side
          <select
            aria-label="Side-by-side"
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
          >
            {[2, 3, 4].map((n) => (
              <option value={n} key={n}>
                {n} portraits
              </option>
            ))}
          </select>
        </label>
        <button onClick={onSelect}>Choose portraits</button>
        <button disabled={start === 0} onClick={() => setIndex(start - 1)}>
          ← Previous
        </button>
        <span>
          {available.length
            ? `${start + 1}–${Math.min(start + count, available.length)} of ${available.length}`
            : "No portraits chosen"}
        </span>
        <button
          disabled={start + count >= available.length}
          onClick={() => setIndex(start + 1)}
        >
          Next →
        </button>
      </div>
      {error && (
        <p role="alert">
          Original photo could not be loaded; using thumbnail. {error}
        </p>
      )}
      <div
        className="tools-comparison"
        style={{ gridTemplateColumns: `repeat(${count},minmax(0,1fr))` }}
      >
        {shown.map((p) => (
          <article key={p.id}>
            <div className="tools-comparison-photo">
              <Picture
                path={photos[p.id] ?? p.thumbnailPath}
                name={p.displayName}
              />
            </div>
            <h3>{p.displayName}</h3>
            <button
              disabled={ws.busy}
              aria-pressed={ws.data.shortlist.includes(p.id)}
              onClick={() =>
                void ws.run({
                  kind: "shortlist",
                  ids: ws.data.shortlist.includes(p.id)
                    ? ws.data.shortlist.filter((id) => id !== p.id)
                    : [...ws.data.shortlist, p.id],
                })
              }
            >
              {ws.data.shortlist.includes(p.id)
                ? "Remove from shortlist"
                : "Add to shortlist"}
            </button>
            <p>{p.notes}</p>
            <small className="tools-path">
              {p.linkedFolderPath ?? "No folder linked"}
            </small>
          </article>
        ))}
      </div>
      {!available.length && (
        <p>
          Select portraits in Bulk edit or on the roster, or add portraits to
          your shortlist from their profiles.
        </p>
      )}
    </section>
  );
}
