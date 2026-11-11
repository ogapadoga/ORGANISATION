import { useCallback, useEffect, useRef, useState } from "react";
import { viewer, type ViewerEntry, type ViewerPreview } from "./service";

export const previewKey = (folder: string | null, entry: ViewerEntry) =>
  JSON.stringify([folder, entry.name, entry.kind, entry.bytes, entry.modified]);

type Request = {
  generation: number;
  entries: { entry: ViewerEntry; key: string }[];
};

export function useThumbnailPreviews(
  active: boolean,
  entries: ViewerEntry[],
  folder: string | null,
  generation: number,
  reset: number,
  onError: (error: string) => void,
) {
  const cache = useRef(new Map<string, ViewerPreview>());
  const queue = useRef<Request | null>(null);
  const worker = useRef<symbol | null>(null);
  const [previews, setPreviews] = useState(
    () => new Map<string, ViewerPreview>(),
  );

  const clear = useCallback(() => {
    worker.current = null;
    queue.current = null;
    cache.current.clear();
    setPreviews(new Map());
  }, []);

  useEffect(
    () => () => {
      worker.current = null;
      queue.current = null;
    },
    [],
  );
  useEffect(clear, [clear, reset]);

  useEffect(() => {
    queue.current = active
      ? {
          generation,
          entries: entries
            .filter((entry) => entry.kind !== "file")
            .map((entry) => ({ entry, key: previewKey(folder, entry) })),
        }
      : null;
    if (!active || worker.current) return;
    const token = Symbol();
    worker.current = token;
    const run = async () => {
      while (worker.current === token && queue.current) {
        const request = queue.current;
        const missing = request.entries.filter(
          ({ key }) => !cache.current.has(key),
        );
        if (!missing.length) break;
        const batch = missing.slice(
          0,
          missing[0].entry.kind === "folder" ? 6 : 12,
        );
        const keys = new Map(batch.map(({ entry, key }) => [entry.id, key]));
        let received = false;
        try {
          await viewer.thumbnails(
            [...keys.keys()],
            request.generation,
            (preview) => {
              if (
                worker.current !== token ||
                queue.current?.generation !== request.generation
              )
                return;
              const key = keys.get(preview.id);
              if (!key) return;
              received = true;
              const saved = cache.current;
              saved.set(key, preview);
              const current = queue.current.entries;
              const limit = Math.max(192, current.length + 24);
              if (saved.size > limit) {
                const wanted = new Set(current.map(({ key }) => key));
                for (const old of saved.keys()) {
                  if (!wanted.has(old)) saved.delete(old);
                  if (saved.size <= limit) break;
                }
              }
              setPreviews(new Map(saved));
            },
          );
        } catch (error) {
          if (worker.current === token && queue.current === request)
            onError(String(error));
        }
        if (!received && queue.current === request) break;
      }
      if (worker.current === token) worker.current = null;
    };
    void run();
  }, [active, entries, folder, generation, onError]);

  return previews;
}
