import { useState, type ReactNode } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { Modal } from "../../components/Modal";
import { ProtectedDeleteModal } from "../../components/ProtectedDeleteModal";
export function Picture({
  path,
  name,
}: {
  path: string | null | undefined;
  name: string;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  return path && broken !== path ? (
    <img
      src={convertFileSrc(path)}
      alt={name}
      onError={() => setBroken(path)}
    />
  ) : (
    <div
      className="tools-photo-placeholder"
      role="img"
      aria-label={`No photo for ${name}`}
    >
      {name.trim().slice(0, 2)}
    </div>
  );
}
export function ConfirmAction({
  title,
  children,
  busy,
  onClose,
  onConfirm,
  danger = false,
  deleteProtection = false,
}: {
  title: string;
  children: ReactNode;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => Promise<boolean>;
  danger?: boolean;
  deleteProtection?: boolean;
}) {
  const ConfirmationModal = deleteProtection ? ProtectedDeleteModal : Modal;
  return (
    <ConfirmationModal
      title={title}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <div className="tools-confirm">{children}</div>
      <div className="dialog-actions">
        <button data-autofocus disabled={busy} onClick={onClose}>
          Cancel
        </button>
        <button
          className={danger ? "danger" : "primary"}
          disabled={busy}
          onClick={() =>
            void onConfirm().then((ok) => {
              if (ok) onClose();
            })
          }
        >
          {busy ? "Working…" : "Confirm"}
        </button>
      </div>
    </ConfirmationModal>
  );
}
export function Pages({
  page,
  total,
  onPage,
  size = 100,
}: {
  page: number;
  total: number;
  onPage: (p: number) => void;
  size?: number;
}) {
  const count = Math.max(1, Math.ceil(total / size)),
    current = Math.min(page, count - 1);
  return (
    <div className="tools-pagination">
      <button disabled={current === 0} onClick={() => onPage(current - 1)}>
        Previous
      </button>
      <span>
        Page {current + 1} of {count} · {total} items
      </span>
      <button
        disabled={current >= count - 1}
        onClick={() => onPage(current + 1)}
      >
        Next
      </button>
    </div>
  );
}
