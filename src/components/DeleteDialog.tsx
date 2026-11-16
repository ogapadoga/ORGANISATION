import { useState } from "react";
import { ProtectedDeleteModal as Modal } from "./ProtectedDeleteModal";
export function DeleteDialog({
  name,
  onDelete,
  onClose,
  itemLabel = "portrait",
}: {
  name: string;
  onDelete: () => Promise<boolean>;
  onClose: () => void;
  itemLabel?: string;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={`Delete ${itemLabel} card?`}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <p className="delete-name">{name}</p>
      <p className="muted">
        This removes the {itemLabel} from ORGANISATION. It does not delete the
        linked folder or its files.
      </p>
      {itemLabel === "portrait" && (
        <p className="muted">
          You can restore this portrait from Catalogue tools → Recently Deleted
          for 30 days, or use Undo.
        </p>
      )}
      <div className="dialog-footer">
        <button disabled={busy} onClick={onClose} autoFocus data-autofocus>
          Cancel
        </button>
        <button
          className="primary danger"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            if (await onDelete()) onClose();
            setBusy(false);
          }}
        >
          Delete card
        </button>
      </div>
    </Modal>
  );
}
