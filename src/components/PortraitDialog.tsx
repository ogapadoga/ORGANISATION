import { userMessage } from "../services/errors";
import { runWorkspaceTask } from "../features/workspace/pending";
import { pickThumbnail } from "../services/thumbnails";
import { folders } from "../services/folders";
import { useState, useEffect, useRef } from "react";
import { ThumbnailAdjuster } from "../features/thumbnail/ThumbnailAdjuster";
import {
  commitCrop,
  releasePhoto,
  type DraftCrop,
} from "../features/thumbnail/service";
import type { Portrait, Section } from "../types/domain";
import { catalogue, type PortraitInput } from "../services/catalogue";
import { Modal } from "./Modal";
import { TagPicker } from "../features/tags/TagAssignment";
import type { Tag } from "../features/tags/types";
import { PHOTO_FORMATS } from "../services/photoFormats";
interface Props {
  portrait: Portrait | null;
  sectionId: string;
  sections: Section[];
  onClose: () => void;
  onSaved: () => Promise<unknown>;
  tags?: Tag[];
  board?: {
    displayTitle: string;
    save: (
      input: PortraitInput,
      image: string | null,
      title: string,
    ) => Promise<unknown>;
  };
}
export function PortraitDialog({
  portrait,
  sectionId,
  sections,
  onClose,
  onSaved,
  board,
  tags = [],
}: Props) {
  const [displayTitle, setDisplayTitle] = useState(board?.displayTitle ?? "");
  const [form, setForm] = useState<PortraitInput>({
    id: portrait?.id ?? null,
    displayName: portrait?.displayName ?? "",
    sectionId: portrait?.sectionId ?? sectionId,
    linkedFolderPath: portrait?.linkedFolderPath ?? null,
    notes: portrait?.notes ?? "",
    tagIds: board ? undefined : (portrait?.tagIds ?? []),
  });
  const [thumbnail, setThumbnail] = useState<string | null>(null);
  const [crop, setCrop] = useState<DraftCrop | undefined>();
  const [adjusting, setAdjusting] = useState(false);
  const ownedCrop = useRef<DraftCrop | undefined>(undefined);
  useEffect(
    () => () => {
      if (ownedCrop.current)
        void releasePhoto(ownedCrop.current.image.token).catch((e) =>
          console.error("Draft cleanup:", e),
        );
    },
    [],
  );
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [picking, setPicking] = useState(false);
  const [creatingTag, setCreatingTag] = useState(false);
  const tagPending = useRef(false);
  const saving = useRef(false);
  const committed = useRef(false);
  const picker = useRef(false);
  const locked = busy || saved;
  const [error, setError] = useState("");
  async function pick(action: () => Promise<void>) {
    if (picker.current || saving.current || committed.current) return;
    picker.current = true;
    setPicking(true);
    try {
      await action();
    } catch (error) {
      setError(userMessage(error));
    } finally {
      picker.current = false;
      setPicking(false);
    }
  }
  async function save() {
    if (saving.current || picker.current || tagPending.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await runWorkspaceTask(async () => {
        if (!committed.current) {
          if (board) await board.save(form, thumbnail, displayTitle);
          else if (crop) await commitCrop(crop, { input: form });
          else await catalogue.save(form, thumbnail);
          committed.current = true;
          setSaved(true);
        }
        await onSaved();
        onClose();
      });
    } catch (e) {
      setError(
        committed.current
          ? `Saved successfully, but the view could not refresh. Retry refresh; the item will not be created again. ${userMessage(e)}`
          : userMessage(e),
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal
      className="portrait-editor"
      title={
        board
          ? portrait
            ? "Edit item"
            : "New item"
          : portrait
            ? "Edit portrait"
            : "Add portrait"
      }
      onClose={() => {
        if (!saving.current && !picker.current && !tagPending.current)
          onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="thumbnail-picker">
          <button
            type="button"
            disabled={locked || picking}
            onClick={() => {
              if (!board) {
                setAdjusting(true);
                return;
              }
              void pick(async () => {
                const path = await pickThumbnail();
                if (path) setThumbnail(path);
              });
            }}
          >
            {board
              ? "Choose cover image…"
              : crop || portrait?.thumbnailPath
                ? "Change photo…"
                : "Add photo…"}
          </button>
          <span className="muted">
            {crop
              ? "Adjusted photo · saved with this portrait"
              : thumbnail
                ? thumbnail.split(/[\\\\/]/).pop()
                : `${PHOTO_FORMATS} · optional`}
          </span>
        </div>
        <label>
          {board ? "Full name" : "Name"}
          <input
            disabled={locked}
            autoFocus
            data-autofocus
            required
            maxLength={300}
            value={form.displayName}
            onChange={(e) => setForm({ ...form, displayName: e.target.value })}
          />
        </label>
        {board && (
          <label>
            Display title
            <input
              disabled={locked}
              required
              maxLength={90}
              placeholder="Three words work best"
              value={displayTitle}
              onChange={(e) => setDisplayTitle(e.target.value)}
            />
          </label>
        )}
        {!board && (
          <label>
            Section
            <select
              disabled={locked}
              value={form.sectionId}
              onChange={(e) => setForm({ ...form, sectionId: e.target.value })}
            >
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="portrait-folder-field">
          <label>
            Linked folder
            <input
              disabled={locked}
              value={form.linkedFolderPath ?? ""}
              placeholder="No linked folder"
              onChange={(e) =>
                setForm({ ...form, linkedFolderPath: e.target.value || null })
              }
            />
          </label>
          <button
            type="button"
            disabled={locked || picking}
            onClick={() =>
              void pick(async () => {
                const path = await folders.pick();
                if (path)
                  setForm((current) => ({
                    ...current,
                    linkedFolderPath: path,
                  }));
              })
            }
          >
            {portrait?.linkedFolderPath ? "Relink Folder…" : "Browse folder…"}
          </button>
        </div>
        <p className="muted">
          Unavailable paths are kept. Your linked files stay untouched.
        </p>
        <label>
          Notes
          <textarea
            disabled={locked}
            rows={2}
            maxLength={20000}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </label>
        {!board && (
          <fieldset className="portrait-tags-field">
            <legend>Collections</legend>
            <TagPicker
              tags={tags}
              selected={form.tagIds ?? []}
              onChange={(tagIds) =>
                setForm((current) => ({ ...current, tagIds }))
              }
              onCreated={onSaved}
              onBusyChange={(value) => {
                tagPending.current = value;
                setCreatingTag(value);
              }}
              disabled={locked}
            />
          </fieldset>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-footer">
          <button
            type="button"
            disabled={busy || picking || creatingTag}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className="primary"
            disabled={
              busy || picking || creatingTag || !form.displayName.trim()
            }
          >
            {busy
              ? saved
                ? "Refreshing…"
                : "Saving…"
              : saved
                ? "Retry refresh"
                : board
                  ? "Save item"
                  : "Save portrait"}
          </button>
        </div>
      </form>
      {adjusting && (
        <ThumbnailAdjuster
          portraitId={portrait?.id}
          initial={crop}
          transferDraft
          onClose={() => setAdjusting(false)}
          onDone={async (draft) => {
            if (ownedCrop.current)
              await releasePhoto(ownedCrop.current.image.token);
            ownedCrop.current = draft;
            setCrop(draft);
          }}
        />
      )}
    </Modal>
  );
}
