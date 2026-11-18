import { useEffect, useState } from "react";
import { boards, type Board } from "../../services/boards";
import { boardFolders } from "../../services/folders";
import { userMessage } from "../../services/errors";
import { usePowerContext } from "./PowerContext";

export function ProjectBoardItems({
  projectId,
  onOpen,
}: {
  projectId: string;
  onOpen: (id: string) => void;
}) {
  const power = usePowerContext()!;
  const [open, setOpen] = useState(false),
    [items, setItems] = useState<Board[] | null>(null),
    [choice, setChoice] = useState(""),
    [error, setError] = useState(""),
    [attempt, retry] = useState(0);
  const links = new Set(
    power.data.project_board_items
      .filter((link) => link.project_id === projectId)
      .map((link) => link.board_id),
  );
  useEffect(() => {
    if (!open) return;
    let current = true;
    setItems(null);
    setError("");
    boards
      .load()
      .then((rows) => {
        if (current) setItems(rows);
      })
      .catch((e) => {
        if (current) setError(userMessage(e));
      });
    return () => {
      current = false;
    };
  }, [open, attempt]);
  const title = (item: Board) =>
    item.displayTitle || item.displayName || "Untitled item";
  const change = (boardId: string, attached: boolean) =>
    power.run({ kind: "projectBoard", projectId, boardId, attached });
  const attached = items?.filter((item) => links.has(item.id));
  const available = items?.filter((item) => !links.has(item.id)) ?? [];
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Board references{attached && ` (${attached.length})`}</summary>
      {open && (
        <>
          {error && (
            <p role="alert">
              {error}{" "}
              <button onClick={() => retry((n) => n + 1)}>
                Refresh Board items
              </button>
            </p>
          )}
          {!items && !error && <p role="status">Loading Board items…</p>}
          {items && (
            <>
              {attached?.map((item) => (
                <div className="power-row" key={item.id}>
                  <button onClick={() => onOpen(item.id)}>{title(item)}</button>
                  {item.linkedFolderPath && (
                    <button
                      aria-label={`Open linked folder for ${title(item)}`}
                      onClick={() =>
                        void boardFolders
                          .open(item.id)
                          .catch((e) => setError(userMessage(e)))
                      }
                    >
                      Open folder
                    </button>
                  )}
                  <button
                    disabled={power.busy}
                    aria-label={`Detach ${title(item)}`}
                    onClick={() => void change(item.id, false)}
                  >
                    Detach
                  </button>
                </div>
              ))}
              {available.length ? (
                <div className="power-row">
                  <label>
                    Board item
                    <select
                      value={
                        available.some((i) => i.id === choice) ? choice : ""
                      }
                      onChange={(e) => setChoice(e.target.value)}
                    >
                      <option value="">Choose a Board item…</option>
                      {available.map((item) => (
                        <option key={item.id} value={item.id}>
                          {title(item)}
                          {item.displayName &&
                          item.displayTitle &&
                          item.displayName !== item.displayTitle
                            ? " · " + item.displayName
                            : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    disabled={
                      power.busy || !available.some((i) => i.id === choice)
                    }
                    onClick={() =>
                      void change(choice, true).then((ok) => {
                        if (ok) setChoice("");
                      })
                    }
                  >
                    Attach Board item
                  </button>
                </div>
              ) : (
                !items.length && (
                  <p>Create an item in Boards to attach it here.</p>
                )
              )}
            </>
          )}
        </>
      )}
    </details>
  );
}
