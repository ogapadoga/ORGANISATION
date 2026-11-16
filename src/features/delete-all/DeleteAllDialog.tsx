import { userMessage } from "../../services/errors";
import { useRef, useState } from "react";
import { ProtectedDeleteModal as Modal } from "../../components/ProtectedDeleteModal";
import { catalogue } from "../../services/catalogue";
import type { DeleteAllResult, DeleteReview } from "./types";
import "./delete-all.css";

export function DeleteAllDialog({
  review,
  beforeDelete,
  onDeleted,
  onClose,
}: {
  review: DeleteReview;
  beforeDelete: () => Promise<void>;
  onDeleted: (result: DeleteAllResult) => Promise<void>;
  onClose: () => void;
}) {
  const [password, setPassword] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [completed, setCompleted] = useState(false);
  const pending = useRef(false);
  const count = review.expectedIds.length;
  return (
    <Modal
      title="Delete all portraits?"
      className="delete-all-dialog"
      onClose={() => {
        if (!pending.current) onClose();
      }}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (pending.current || completed || !password || !confirmed || !count)
            return;
          pending.current = true;
          setBusy(true);
          setError("");
          const entered = password;
          setPassword("");
          try {
            await beforeDelete();
            const result = await catalogue.deleteAll(
              review.scope,
              entered,
              review.expectedIds,
            );
            setCompleted(true);
            try {
              await onDeleted(result);
              onClose();
            } catch (refreshError) {
              setError(
                `The portraits were deleted and a recovery backup was saved. Close and reopen the page to refresh it. ${userMessage(refreshError)}`,
              );
            }
          } catch (deleteError) {
            setError(userMessage(deleteError));
          } finally {
            pending.current = false;
            setBusy(false);
          }
        }}
      >
        <p className="delete-all-scope">
          <strong>
            {count} {count === 1 ? "portrait" : "portraits"}
          </strong>{" "}
          in {review.scope.kind === "category" ? "category" : "collection"}{" "}
          <strong>“{review.name}”</strong>
        </p>
        <p>
          This deletes these portrait cards from ORGANISATION, including other
          collections they appear in. Search and view filters do not limit this
          action.
        </p>
        <p>
          The {review.scope.kind === "category" ? "category" : "collection"}{" "}
          stays. Your linked folders and their files are never deleted.
        </p>
        <p className="muted">
          A verified recovery backup will be saved first. You can restore it
          from Backup. If the backup fails, deletion will not proceed.
        </p>
        <p>
          These portraits also remain in Recently Deleted for 30 days. Undo
          restores the whole deletion together.
        </p>
        <label className="checkbox delete-all-confirm">
          <input
            type="checkbox"
            checked={confirmed}
            disabled={busy || completed}
            onChange={(event) => setConfirmed(event.target.checked)}
          />
          I understand these portrait cards will be deleted everywhere they
          appear.
        </label>
        <label>
          Deletion password
          <input
            type="password"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={256}
            value={password}
            disabled={busy || completed}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {busy && (
          <p role="status">Creating recovery backup and deleting portraits…</p>
        )}
        <div className="dialog-footer">
          <button type="button" disabled={busy} onClick={onClose}>
            {completed ? "Close" : "Cancel"}
          </button>
          <button
            type="submit"
            className="delete-all-button"
            disabled={busy || completed || !count || !password || !confirmed}
          >
            {busy ? "Working…" : "Delete all"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
