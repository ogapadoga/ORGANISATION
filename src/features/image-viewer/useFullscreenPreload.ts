import { useCallback, useEffect, useRef } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { viewer, type ViewerEntry, type ViewerImage } from "./service";

const maxDecodedBytes = 48 * 1024 * 1024;

export function imageSource(photo: ViewerImage) {
  return photo.preview?.data ?? convertFileSrc(photo.path);
}

function decodedBytes(photo: ViewerImage) {
  const { width, height } = photo.preview ?? photo;
  return width * height * 4;
}

export function useFullscreenPreload(
  active: boolean,
  entries: ViewerEntry[],
  selected: string | null,
  generation: number,
) {
  // Retain the decoded image element until it leaves the current neighborhood.
  const ready = useRef(
    new Map<string, { photo: ViewerImage; image: HTMLImageElement }>(),
  );

  const requests = useRef(new Map<string, Promise<ViewerImage>>());
  const loadPhoto = useCallback((id: string, generation: number) => {
    const key = `${generation}:${id}`;
    const cached = ready.current.get(key);
    if (cached) return Promise.resolve(cached.photo);
    const existing = requests.current.get(key);
    if (existing) return existing;
    // An arrow press can arrive while the neighboring preview is being built.
    const request = viewer.image(id, generation).finally(() => {
      requests.current.delete(key);
    });
    requests.current.set(key, request);
    return request;
  }, []);

  const previous = useRef({ generation, index: -1, direction: 1 });
  useEffect(() => {
    const cache = ready.current;
    const index = entries.findIndex((entry) => entry.id === selected);
    if (
      !active ||
      index < 0 ||
      typeof HTMLImageElement.prototype.decode !== "function"
    ) {
      cache.clear();
      previous.current = { generation, index: -1, direction: 1 };
      return;
    }

    const last = previous.current;
    const direction =
      last.generation === generation && last.index >= 0
        ? Math.sign(index - last.index) || last.direction
        : 1;
    previous.current = { generation, index, direction };

    const key = (id: string) => `${generation}:${id}`;
    const nearby = new Set(
      entries
        .slice(Math.max(0, index - 1), index + 2)
        .map((entry) => key(entry.id)),
    );
    for (const id of cache.keys()) {
      if (!nearby.has(id)) cache.delete(id);
    }

    let cancelled = false;
    let pending: HTMLImageElement | undefined;
    const warmNeighbors = async () => {
      for (const entry of [
        entries[index + direction],
        entries[index - direction],
      ]) {
        if (cancelled) break;
        if (!entry || cache.has(key(entry.id))) continue;
        try {
          const photo = await loadPhoto(entry.id, generation);
          const retained = [...cache.values()].reduce(
            (bytes, item) => bytes + decodedBytes(item.photo),
            0,
          );
          if (cancelled || retained + decodedBytes(photo) > maxDecodedBytes)
            continue;
          pending = new Image();
          pending.fetchPriority = "low";
          pending.src = imageSource(photo);
          await pending.decode();
          if (!cancelled) cache.set(key(entry.id), { photo, image: pending });
        } catch {
          // A failed speculative load leaves the normal image open path available.
        } finally {
          pending = undefined;
        }
      }
    };
    const timer = window.setTimeout(() => void warmNeighbors(), 35);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      pending?.removeAttribute("src");
    };
  }, [active, entries, selected, generation, loadPhoto]);

  return loadPhoto;
}
