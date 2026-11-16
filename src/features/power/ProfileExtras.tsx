import { userMessage } from "../../services/errors";
import { useState } from "react";
import { createPortal } from "react-dom";
import { ProtectedDeleteModal } from "../../components/ProtectedDeleteModal";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import type { Portrait } from "../../types/domain";
import { usePowerContext } from "./PowerContext";
import { ThumbnailAdjuster } from "../thumbnail/ThumbnailAdjuster";
import { commitCrop } from "../thumbnail/service";
import { ReviewControls } from "./ReviewControls";
import "./power.css";
export function ConfirmButton({
  children,
  onConfirm,
  disabled = false,
  deleteProtection = false,
}: {
  children: React.ReactNode;
  onConfirm: () => void;
  disabled?: boolean;
  deleteProtection?: boolean;
}) {
  const [confirm, setConfirm] = useState(false);
  if (confirm && deleteProtection)
    return createPortal(
      <ProtectedDeleteModal
        title={`${typeof children === "string" ? children : "Delete item"}?`}
        onClose={() => {
          if (!disabled) setConfirm(false);
        }}
      >
        <p>
          Remove this item from ORGANISATION? Linked folders and original source
          files stay untouched.
        </p>
        <div className="dialog-footer">
          <button
            type="button"
            disabled={disabled}
            autoFocus
            data-autofocus
            onClick={() => setConfirm(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="danger"
            disabled={disabled}
            onClick={() => {
              setConfirm(false);
              onConfirm();
            }}
          >
            Yes
          </button>
        </div>
      </ProtectedDeleteModal>,
      document.body,
    );
  return confirm ? (
    <span className="power-confirm">
      Confirm?{" "}
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          setConfirm(false);
          onConfirm();
        }}
      >
        Yes
      </button>
      <button type="button" onClick={() => setConfirm(false)}>
        Cancel
      </button>
    </span>
  ) : (
    <button type="button" disabled={disabled} onClick={() => setConfirm(true)}>
      {children}
    </button>
  );
}
export function ProfileExtras({ portrait }: { portrait: Portrait }) {
  const power = usePowerContext();
  const [editing, setEditing] = useState<string | null | undefined>(undefined),
    [label, setLabel] = useState("Portfolio"),
    [message, setMessage] = useState("");
  if (!power) return null;
  const photos = power.data.portrait_photos.filter(
      (p) => p.portrait_id === portrait.id,
    ),
    links = power.data.portrait_links.filter(
      (p) => p.portrait_id === portrait.id,
    );
  return (
    <section className="power-profile" aria-label="Photos and folder links">
      <section className="profile-group" aria-label="Rating">
        <h4>Rating</h4>
        <ReviewControls portraitId={portrait.id} />
      </section>
      <section className="profile-group" aria-label="Photo album">
        <h4>
          Photo album <small>{photos.length}</small>
        </h4>
        <button disabled={power.busy} onClick={() => setEditing(null)}>
          + Add photo
        </button>
        <div className="power-album">
          {photos.map((photo) => (
            <article key={photo.id}>
              <img
                src={convertFileSrc(photo.thumbnail_path)}
                alt={photo.label}
                loading="lazy"
              />
              <input
                aria-label="Photo label"
                defaultValue={photo.label}
                key={photo.id + photo.label}
                maxLength={120}
                onBlur={(e) => {
                  if (e.target.value !== photo.label)
                    void power.run({
                      kind: "photoLabel",
                      id: photo.id,
                      label: e.target.value,
                    });
                }}
              />
              <button
                disabled={power.busy}
                onClick={() => setEditing(photo.id)}
              >
                Crop / colour
              </button>
              <button
                disabled={
                  power.busy || portrait.thumbnailPath === photo.thumbnail_path
                }
                onClick={() => void power.run({ kind: "cover", id: photo.id })}
              >
                {portrait.thumbnailPath === photo.thumbnail_path
                  ? "Current cover"
                  : "Use as cover"}
              </button>
              {portrait.thumbnailPath !== photo.thumbnail_path && (
                <ConfirmButton
                  deleteProtection
                  disabled={power.busy}
                  onConfirm={() =>
                    void power.run({ kind: "deletePhoto", id: photo.id })
                  }
                >
                  Remove photo
                </ConfirmButton>
              )}
            </article>
          ))}
        </div>
        {editing !== undefined && (
          <ThumbnailAdjuster
            photoId={editing ?? undefined}
            onClose={() => setEditing(undefined)}
            onDone={async (draft) => {
              await power.task(() =>
                commitCrop(draft, {
                  id: portrait.id,
                  album: true,
                  photoId: editing ?? undefined,
                }),
              );
              setEditing(undefined);
            }}
          />
        )}
      </section>
      <section className="profile-group" aria-label="Folder links">
        <h4>Folder links</h4>
        <p className="power-hint">
          Double-click uses the default folder. Your folders stay on disk.
        </p>
        {links.map((link) => (
          <div className="power-link" key={link.id}>
            <strong>{link.label}</strong>
            <span title={link.path}>{link.path}</span>
            <button
              onClick={() => {
                void invoke("power_open_link", { id: link.id }).catch((e) =>
                  setMessage(userMessage(e)),
                );
              }}
            >
              Open
            </button>
            <button
              disabled={power.busy || portrait.linkedFolderPath === link.path}
              onClick={() =>
                void power.run({ kind: "defaultLink", id: link.id })
              }
            >
              {portrait.linkedFolderPath === link.path
                ? "Default"
                : "Make default"}
            </button>
            <ConfirmButton
              disabled={power.busy}
              onConfirm={() =>
                void power.run({ kind: "deleteLink", id: link.id })
              }
            >
              Remove link
            </ConfirmButton>
          </div>
        ))}
        <div className="power-row">
          <input
            aria-label="Folder link label"
            value={label}
            maxLength={120}
            onChange={(e) => setLabel(e.target.value)}
          />
          <button
            disabled={power.busy || !label.trim()}
            onClick={() => {
              void open({
                directory: true,
                multiple: false,
                title: "Choose folder to link",
              })
                .then((path) => {
                  if (typeof path === "string")
                    return power.run({
                      kind: "link",
                      id: null,
                      portraitId: portrait.id,
                      label,
                      path,
                    });
                })
                .catch((e) => setMessage(userMessage(e)));
            }}
          >
            + Choose folder
          </button>
        </div>
        {(message || power.error) && (
          <p role="alert">{message || power.error}</p>
        )}
      </section>
    </section>
  );
}
