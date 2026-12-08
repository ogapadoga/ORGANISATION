import { userMessage } from "../../services/errors";
import { useEffect, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { runWorkspaceTask } from "../workspace/pending";
import { imageBatch, type BatchItem } from "./batch";
import type { Portrait, Section } from "../../types/domain";
import { catalogue, type PortraitInput } from "../../services/catalogue";
import { importPhoto, releasePhoto, commitCrop } from "../thumbnail/service";
import { freshTransform } from "../thumbnail/geometry";
import { Modal } from "../../components/Modal";
import {
  MAX_PHOTO_BYTES,
  PHOTO_FORMATS,
  photoStem,
} from "../../services/photoFormats";
export type ImageSource = string | File;
export function imageName(source: ImageSource) {
  const file =
    typeof source === "string"
      ? (source.split(/[\\/]/).pop() ?? "")
      : source.name;
  const name = photoStem(file)?.trim();
  if (name === undefined) return null;
  return name.length && name.length <= 300 ? name : null;
}
export function ImageImportDialog({
  sources,
  sectionId,
  portrait,
  sections,
  onClose,
  onSaved,
}: {
  sources: ImageSource[];
  sectionId: string;
  portrait?: Portrait;
  sections: Section[];
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const album = !!portrait && sources.length > 1;
  const [busy, setBusy] = useState(false);
  const keys = useRef(sources.map(() => crypto.randomUUID()));
  const savedKeys = useRef(new Set<string>());
  const job = useRef<string | null>(null);
  const stopped = useRef(false);
  const [paused, setPaused] = useState(false);
  const [stopping, setStopping] = useState(false);
  useEffect(() => {
    if (!busy || !isTauri()) return;
    const unlisten = getCurrentWindow().onCloseRequested(() => {
      stopped.current = true;
      if (job.current && !portrait)
        void imageBatch
          .control(job.current, "cancel")
          .catch((error) => setError(userMessage(error)));
    });
    void unlisten.catch((error) => setError(userMessage(error)));
    return () => {
      void unlisten.then(
        (stop) => stop(),
        (error) => setError(userMessage(error)),
      );
    };
  }, [busy, portrait]);
  const [destination, setDestination] = useState(sectionId);
  const [useFilename, setUseFilename] = useState(false);

  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const names = sources.map(imageName);
  const invalid = sources.findIndex(
    (source, index) =>
      !names[index] ||
      (source instanceof File && source.size > MAX_PHOTO_BYTES),
  );
  async function save() {
    if (invalid >= 0 || job.current) return;
    setBusy(true);
    setError("");
    setPaused(false);
    setStopping(false);
    stopped.current = false;
    const jobId = crypto.randomUUID();
    job.current = jobId;
    let unlisten: (() => void) | undefined;
    let base = savedKeys.current.size;
    try {
      await runWorkspaceTask(async () => {
        try {
          if (portrait && album) {
            const failures: string[] = [];
            for (const [index, source] of sources.entries()) {
              if (stopped.current) break;
              const key = keys.current[index];
              if (savedKeys.current.has(key)) continue;
              try {
                const image = await importPhoto(
                  typeof source === "string"
                    ? { kind: "file", path: source }
                    : {
                        kind: "bytes",
                        bytes: Array.from(
                          new Uint8Array(await source.arrayBuffer()),
                        ),
                      },
                );
                if (!image) throw new Error("The image could not be opened.");
                try {
                  await commitCrop(
                    { image, transform: freshTransform() },
                    { id: portrait.id, album: true, photoId: key },
                  );
                  savedKeys.current.add(key);
                  setProgress(savedKeys.current.size);
                } finally {
                  await releasePhoto(image.token);
                }
              } catch (cause) {
                failures.push(names[index] + ": " + userMessage(cause));
              }
            }
            if (failures.length) throw new Error(failures.join("\n"));
          } else if (portrait) {
            const source = sources[0];
            const input: PortraitInput = {
              id: portrait.id,
              sectionId: portrait.sectionId,
              displayName: useFilename ? names[0]! : portrait.displayName,
              linkedFolderPath: portrait.linkedFolderPath,
              notes: portrait.notes,
              tagIds: portrait.tagIds,
            };
            if (typeof source === "string") await catalogue.save(input, source);
            else
              await catalogue.saveImageBytes(
                input,
                Array.from(new Uint8Array(await source.arrayBuffer())),
              );
            savedKeys.current.add(keys.current[0]);
            setProgress(1);
          } else {
            unlisten = await imageBatch.progress(jobId, (completed) =>
              setProgress(base + completed),
            );
            let cursor = 0;
            while (cursor < sources.length && !stopped.current) {
              const items: BatchItem[] = [];
              let rawBytes = 0;
              while (cursor < sources.length && items.length < 24) {
                const index = cursor,
                  source = sources[index],
                  key = keys.current[index];
                if (savedKeys.current.has(key)) {
                  cursor++;
                  continue;
                }
                if (
                  source instanceof File &&
                  items.length &&
                  rawBytes + source.size > 32 * 1024 * 1024
                )
                  break;
                cursor++;
                let payload: BatchItem["source"];
                if (typeof source === "string")
                  payload = { kind: "path", path: source };
                else {
                  rawBytes += source.size;
                  payload = {
                    kind: "bytes",
                    bytes: Array.from(
                      new Uint8Array(await source.arrayBuffer()),
                    ),
                  };
                }
                items.push({
                  key,
                  input: {
                    id: null,
                    sectionId: destination,
                    displayName: names[index]!,
                    linkedFolderPath: null,
                    notes: "",
                  },
                  source: payload,
                });
              }
              if (!items.length || stopped.current) break;
              base = savedKeys.current.size;
              const result = await imageBatch.run(jobId, items);
              for (const item of result.results)
                if (item.status === "saved") savedKeys.current.add(item.key);
              setProgress(savedKeys.current.size);
              const failed = result.results.find(
                (item) => item.status === "error",
              );
              if (failed)
                throw new Error(
                  failed.error ?? "An image could not be imported.",
                );
              if (result.results.some((item) => item.status === "cancelled")) {
                stopped.current = true;
                break;
              }
            }
          }
          await onSaved();
          if (savedKeys.current.size === sources.length) onClose();
          else
            setError(
              "Import stopped. Continue to import the remaining images.",
            );
        } finally {
          unlisten?.();
          if (!portrait) await imageBatch.control(jobId, "finish");
        }
      });
    } catch (error) {
      try {
        await onSaved();
        setError(
          savedKeys.current.size +
            " of " +
            sources.length +
            " saved. " +
            userMessage(error),
        );
      } catch (refreshError) {
        setError(
          userMessage(error) +
            " Catalogue refresh failed: " +
            userMessage(refreshError),
        );
      }
    } finally {
      job.current = null;
      setBusy(false);
      setPaused(false);
      setStopping(false);
    }
  }
  async function control(action: "pause" | "resume" | "cancel") {
    if (!job.current) return;
    try {
      if (action === "cancel") {
        stopped.current = true;
        setStopping(true);
      }
      await imageBatch.control(job.current, action);
      setPaused(action === "pause");
    } catch (error) {
      setError(userMessage(error));
      setStopping(false);
    }
  }
  const remaining = sources.filter(
    (_, index) => !savedKeys.current.has(keys.current[index]),
  );
  return (
    <Modal
      title={
        album
          ? "Add photos to album"
          : portrait
            ? "Replace portrait photo"
            : "Import portraits"
      }
      onClose={() => !busy && onClose()}
      className="jpg-import-dialog"
    >
      <p className="muted">
        {album
          ? `Add these photos to the album for ${portrait.displayName}.`
          : portrait
            ? `Replace the photo for ${portrait.displayName}. The original image stays where it is.`
            : `Each ${PHOTO_FORMATS} photo creates a portrait named after its file. Originals stay where they are.`}
      </p>
      <ul className="jpg-import-list">
        {remaining.map((source, index) => (
          <li
            key={`${index}-${typeof source === "string" ? source : source.name}`}
          >
            <span>
              {typeof source === "string"
                ? source.split(/[\\/]/).pop()
                : source.name}
            </span>
            <strong>{imageName(source) ?? "Invalid image filename"}</strong>
          </li>
        ))}
      </ul>
      {album ? null : portrait ? (
        <label className="jpg-import-choice">
          <input
            type="checkbox"
            checked={useFilename}
            onChange={(event) => setUseFilename(event.target.checked)}
          />
          Use filename as name (currently “{portrait.displayName}”)
        </label>
      ) : (
        <label className="jpg-import-section">
          Add to column
          <select
            value={destination}
            disabled={busy || progress > 0}
            onChange={(event) => setDestination(event.target.value)}
          >
            {sections.map((section) => (
              <option key={section.id} value={section.id}>
                {section.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {invalid >= 0 && (
        <p className="error" role="alert">
          Choose {PHOTO_FORMATS} files with names of 1–300 characters. Dropped
          photos can be up to 32 MB; choose larger camera RAW files with Import.
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {busy && (
        <p role="status">
          {stopping
            ? "Stopping after active images finish…"
            : paused
              ? "Paused. Active image preparation may finish before resuming."
              : `Importing ${progress} of ${sources.length}…`}
        </p>
      )}
      <div className="dialog-footer">
        {busy && !portrait && (
          <>
            <button
              disabled={stopping}
              onClick={() => void control(paused ? "resume" : "pause")}
            >
              {paused ? "Resume" : "Pause"}
            </button>
            <button disabled={stopping} onClick={() => void control("cancel")}>
              Stop import
            </button>
          </>
        )}
        <button disabled={busy} onClick={onClose}>
          Cancel
        </button>
        <button
          className="primary"
          disabled={busy || invalid >= 0 || !remaining.length}
          onClick={() => void save()}
        >
          {album
            ? `Add ${remaining.length} ${remaining.length === 1 ? "photo" : "photos"} to album`
            : portrait
              ? "Replace photo"
              : `Import ${remaining.length} ${remaining.length === 1 ? "portrait" : "portraits"}`}
        </button>
      </div>
    </Modal>
  );
}
