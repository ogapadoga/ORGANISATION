import { listen } from "@tauri-apps/api/event";
import { useContext, useEffect, useState } from "react";
import { userMessage } from "../../services/errors";
import type { Portrait } from "../../types/domain";
import { Picture } from "./common";
import { workspaceApi } from "./service";
import type { FaceStatus, SemanticMatch, SemanticStatus } from "./types";
import { SelectionContext } from "./useSelection";

const LIMIT = 40;

export function VisualSearchPanel({
  people,
  onCompare,
}: {
  people: Portrait[];
  onCompare: () => void;
}) {
  const selection = useContext(SelectionContext)!;
  const [status, setStatus] = useState<SemanticStatus | null>(null),
    [faces, setFaces] = useState<FaceStatus | null>(null),
    [phase, setPhase] = useState<"photos" | "faces">("photos"),
    [query, setQuery] = useState(""),
    [busy, setBusy] = useState<"index" | "search" | null>(null),
    [progress, setProgress] = useState<{ done: number; total: number } | null>(
      null,
    ),
    [results, setResults] = useState<SemanticMatch[] | null>(null),
    [heading, setHeading] = useState(""),
    [error, setError] = useState("");
  const map = new Map(people.map((p) => [p.id, p]));
  const shown = (results ?? []).filter((r) => map.has(r.id));
  const ready = !!status?.modelAvailable;
  const faceReady = !!faces?.modelAvailable;
  const single =
    selection.ids.size === 1 ? [...selection.ids][0] : (null as string | null);

  function refresh() {
    // Faces are optional: without the face model the rest of visual search still works.
    void Promise.resolve()
      .then(() => workspaceApi.faceStatus())
      .then(setFaces)
      .catch(() => setFaces(null));
    return workspaceApi
      .semanticStatus()
      .then(setStatus)
      .catch((e) => setError(userMessage(e)));
  }
  useEffect(() => {
    void refresh();
    const stops: (() => void)[] = [];
    let live = true;
    for (const event of ["semantic-index-progress", "face-index-progress"])
      void listen<{ done: number; total: number }>(event, (e) =>
        setProgress(e.payload),
      )
        .then((unlisten) => {
          if (live) stops.push(unlisten);
          else unlisten();
        })
        .catch(() => {});
    return () => {
      live = false;
      stops.forEach((stop) => stop());
    };
  }, []);

  function index() {
    setBusy("index");
    setError("");
    setProgress(null);
    setPhase("photos");
    void (ready ? workspaceApi.semanticIndex() : Promise.resolve(null))
      .then(() => {
        if (!faceReady) return;
        setPhase("faces");
        setProgress(null);
        return workspaceApi.faceIndex();
      })
      .then(() => refresh())
      .catch((e) => setError(userMessage(e)))
      .finally(() => {
        setBusy(null);
        setProgress(null);
      });
  }
  function show(title: string, request: Promise<SemanticMatch[]>) {
    setBusy("search");
    setError("");
    void request
      .then((r) => {
        setResults(r);
        setHeading(title);
      })
      .catch((e) => setError(userMessage(e)))
      .finally(() => setBusy(null));
  }
  function similar(id: string) {
    show(
      `Most similar to ${map.get(id)?.displayName ?? "this portrait"}`,
      workspaceApi.semanticSimilar(id, LIMIT),
    );
  }
  function samePerson(id: string) {
    show(
      `Likely the same person as ${map.get(id)?.displayName ?? "this portrait"}`,
      workspaceApi.faceSimilar(id, LIMIT),
    );
  }

  return (
    <section aria-label="Visual search">
      <h2>Visual search (prototype)</h2>
      <p>
        Describe a photo in words, or find portraits that look alike. An
        on-device model reads app-managed thumbnails only. Nothing leaves this
        computer and no catalogue records change.
      </p>
      {status && !ready && (
        <p role="alert">
          The visual search model is not installed. Put the {status.modelName}{" "}
          files in <code>{status.modelDir}</code> and reopen this tab.
        </p>
      )}
      {status && ready && (
        <p role="status">
          {status.indexed} of {status.total} portrait photos indexed with{" "}
          {status.modelName}.
          {status.indexed < status.total &&
            " Index new photos to include them in results."}
        </p>
      )}
      {faces && faceReady && (
        <p role="status">
          Faces found in {faces.faces} of {faces.total} portrait photos (
          {faces.checked} checked).
          {faces.checked < faces.total &&
            " Index photos to look for faces in the rest."}
        </p>
      )}
      {faces && !faceReady && (
        <p>
          To find the same person, put the SFace face model in{" "}
          <code>{faces.modelPath}</code> and reopen this tab.
        </p>
      )}
      <div className="tools-actions">
        <button disabled={!(ready || faceReady) || !!busy} onClick={index}>
          {busy === "index"
            ? progress
              ? `${phase === "faces" ? "Finding faces" : "Indexing"} ${progress.done} of ${progress.total}…`
              : "Loading the model…"
            : "Index photos"}
        </button>
        <button
          disabled={!ready || !!busy || !single}
          title={single ? undefined : "Select exactly one portrait"}
          onClick={() => single && similar(single)}
        >
          Find similar to selected
        </button>
        <button
          disabled={!faceReady || !!busy || !single}
          title={single ? undefined : "Select exactly one portrait"}
          onClick={() => single && samePerson(single)}
        >
          Find this person
        </button>
      </div>
      <form
        className="tools-actions"
        onSubmit={(e) => {
          e.preventDefault();
          const text = query.trim();
          if (text)
            show(
              `Best matches for “${text}”`,
              workspaceApi.semanticSearch(text, LIMIT),
            );
        }}
      >
        <label>
          Describe what to find
          <input
            maxLength={300}
            value={query}
            placeholder="e.g. smiling, red dress, outdoors"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button
          className="primary"
          type="submit"
          disabled={!ready || !!busy || !query.trim()}
        >
          {busy === "search" ? "Searching…" : "Search"}
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {results && (
        <article className="tools-duplicate-group" aria-label="Visual results">
          <h3>
            {heading} · {shown.length} portraits
          </h3>
          {!shown.length && (
            <p>No matching indexed portraits. Index photos, then try again.</p>
          )}
          <div className="tools-mini-grid">
            {shown.map((r) => {
              const p = map.get(r.id)!;
              return (
                <div key={r.id}>
                  <Picture path={p.thumbnailPath} name={p.displayName} />
                  <span>{p.displayName}</span>
                  <button
                    disabled={!!busy}
                    aria-label={`Find portraits similar to ${p.displayName}`}
                    onClick={() => similar(r.id)}
                  >
                    Similar
                  </button>
                </div>
              );
            })}
          </div>
          {!!shown.length && (
            <div className="tools-actions">
              <button
                onClick={() =>
                  selection.setIds(new Set(shown.map((r) => r.id)))
                }
              >
                Select these portraits
              </button>
              <button
                onClick={() => {
                  selection.setIds(new Set(shown.map((r) => r.id)));
                  onCompare();
                }}
              >
                Compare these portraits
              </button>
            </div>
          )}
        </article>
      )}
    </section>
  );
}
