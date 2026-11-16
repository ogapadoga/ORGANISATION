import { userMessage } from "../../services/errors";
import { useEffect, useState } from "react";
import { Modal } from "../../components/Modal";
import { notes, type ProjectNote } from "../keep-notes/service";
export function SavedNotePicker({
  busy,
  onClose,
  onChoose,
}: {
  busy: boolean;
  onClose: () => void;
  onChoose: (note: ProjectNote, text: string) => Promise<void>;
}) {
  const [values, setValues] = useState<ProjectNote[]>([]),
    [error, setError] = useState(""),
    [loaded, setLoaded] = useState(false),
    [query, setQuery] = useState("");
  useEffect(() => {
    void notes
      .load()
      .then((values) => {
        setValues(values.filter((note) => note.state === "active"));
        setLoaded(true);
      })
      .catch((error) => setError(userMessage(error)));
  }, []);
  const matches = values.filter((note) =>
    (note.title + " " + note.body).toLowerCase().includes(query.toLowerCase()),
  );
  return (
    <Modal
      title="Copy a saved note to this canvas"
      onClose={() => !busy && onClose()}
    >
      <p>
        This copies the note text and checklist marks. The original Notes entry
        stays unchanged. Canvas notes support up to 4,000 text characters.
      </p>
      <input
        aria-label="Find saved note"
        placeholder="Find a saved note…"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {error && <p role="alert">{error}</p>}
      {!loaded && !error && <p role="status">Loading notes…</p>}
      <div
        style={{ display: "grid", gap: 8, maxHeight: "50vh", overflow: "auto" }}
      >
        {matches.slice(0, 80).map((note) => {
          const text = [
            note.body,
            ...note.items.map(
              (item) => `${item.checked ? "☑" : "☐"} ${item.text}`,
            ),
          ]
            .filter(Boolean)
            .join("\n");
          return (
            <button
              key={note.id}
              disabled={busy || text.length > 4000}
              title={
                text.length > 4000
                  ? "This note is too long for a canvas note."
                  : "Copy to canvas"
              }
              aria-label={`Copy saved note ${note.title || "Untitled note"}`}
              onClick={() => void onChoose(note, text)}
            >
              {note.title || "Untitled note"}
              {text.length > 4000 ? " · exceeds 4,000 characters" : ""}
            </button>
          );
        })}
      </div>
      {loaded && !matches.length && (
        <p>
          No matching active notes. Create one in Notes, or add a new canvas
          note.
        </p>
      )}
      {matches.length > 80 && (
        <p>
          Showing the first 80 matches. Narrow your search to find another note.
        </p>
      )}
    </Modal>
  );
}
