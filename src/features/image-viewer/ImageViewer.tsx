import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { ActionsMenu, type MenuPosition } from "../../components/ActionsMenu";
import { useThumbnailMarquee } from "./useThumbnailMarquee";
import { useThumbnailWindow } from "./useThumbnailWindow";
import { previewKey, useThumbnailPreviews } from "./useThumbnailPreviews";
import { imageSource, useFullscreenPreload } from "./useFullscreenPreload";
import { FolderNavigator } from "./FolderNavigator";
import {
  viewer,
  type ViewerEntry,
  type ViewerImage,
  type ViewerListing,
} from "./service";
import "./image-viewer.css";

const recentFoldersKey = "organisation-v2:image-viewer:recent-folders";
const recentFoldersLimit = 20;
const thumbnailSizeRange = { min: 120, max: 280, step: 20 };
const maxDeleteSelection = 48;
const fullscreenZoom = { min: 0.2, max: 8, step: 1.25 };
const isPicture = (entry: ViewerEntry) =>
  entry.kind === "image" || entry.kind === "psd";

function readRecentFolders(): string[] | null {
  try {
    const paths: unknown = JSON.parse(
      localStorage.getItem(recentFoldersKey) ?? "[]",
    );
    if (!Array.isArray(paths)) return null;
    return paths
      .filter(
        (path): path is string => typeof path === "string" && path.length > 0,
      )
      .slice(0, recentFoldersLimit);
  } catch {
    return null;
  }
}

function rememberRecentFolder(folder: string, fallback: string[]) {
  const paths = readRecentFolders() ?? [];
  const recent = [...new Set([folder, ...paths, ...fallback])].slice(
    0,
    recentFoldersLimit,
  );
  try {
    localStorage.setItem(recentFoldersKey, JSON.stringify(recent));
  } catch {
    // Keep the current window's history usable if profile storage is unavailable.
  }
  return recent;
}

const empty: ViewerListing = {
  folder: null,
  parent: null,
  breadcrumbs: [],
  entries: [],
  selected: null,
  generation: 0,
};
const bytes = (value: number) =>
  value >= 1048576
    ? `${(value / 1048576).toFixed(1)} MB`
    : `${Math.ceil(value / 1024)} KB`;
const groupName = (entry: ViewerEntry) =>
  entry.kind === "folder"
    ? "Folders"
    : entry.extension === "EPS"
      ? "Encapsulated PostScript"
      : entry.kind === "image" || entry.kind === "psd"
        ? `${entry.extension} images`
        : entry.extension
          ? `${entry.extension} files`
          : "Other files";
const orderedEntries = (entries: ViewerEntry[], query: string) =>
  entries
    .filter((entry) =>
      entry.name.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
    )
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
export function ImageViewer() {
  const [showFolders, setShowFolders] = useState(true);
  const [listing, setListing] = useState(empty),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [address, setAddress] = useState(""),
    [query, setQuery] = useState(""),
    [size, setSize] = useState(220);
  const [selection, setSelection] = useState<Set<string>>(() => new Set()),
    [previewReset, setPreviewReset] = useState(0),
    [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [image, setImage] = useState<
      (ViewerImage & { id: string; generation: number }) | null
    >(null),
    [cinema, setCinema] = useState(false),
    [chrome, setChrome] = useState(true),
    [zoom, setZoom] = useState(1),
    [pan, setPan] = useState({ x: 0, y: 0 });
  const [zoomMenu, setZoomMenu] = useState<MenuPosition>();
  const [originalReady, setOriginalReady] = useState<ViewerImage | null>(null);
  const [brokenPreview, setBrokenPreview] = useState<ViewerImage | null>(null);
  const zoomed = zoom > 1;
  useEffect(() => {
    if (
      !cinema ||
      !image?.preview ||
      image.previewOnly ||
      brokenPreview === image ||
      !zoomed
    )
      return;
    const original = new Image();
    original.src = convertFileSrc(image.path);
    let current = true;
    void original.decode().then(
      () => {
        if (current) setOriginalReady(image);
      },
      () => {},
    );
    return () => {
      current = false;
      original.removeAttribute("src");
    };
  }, [cinema, image, brokenPreview, zoomed]);
  const zoomBy = useCallback((factor: number) => {
    setZoom((current) =>
      Math.max(
        fullscreenZoom.min,
        Math.min(fullscreenZoom.max, current * factor),
      ),
    );
  }, []);
  const [trail, setTrail] = useState<{ items: string[]; index: number }>({
    items: [],
    index: -1,
  });
  const [recentMenu, setRecentMenu] = useState<string[] | null>(null);
  const [editingAddress, setEditingAddress] = useState(false);
  const addressInput = useRef<HTMLInputElement>(null);
  const editAddressButton = useRef<HTMLButtonElement>(null);
  const breadcrumbBar = useRef<HTMLElement>(null);
  const recentCache = useRef<string[]>([]);
  const recentButton = useRef<HTMLButtonElement>(null);
  const thumbnailGrid = useRef<HTMLElement>(null);
  const fullscreenView = useRef<HTMLDivElement>(null);
  const tileToReveal = useRef<{ id: string; focus: boolean } | null>(null);
  const [deleting, setDeleting] = useState(false),
    [notice, setNotice] = useState("");
  const deleteBusy = useRef(false);
  const clipboardBusy = useRef<"copy" | "paste" | null>(null);
  const queuedPaste = useRef<{
    folder: string;
    generation: number;
    sequence: number;
  } | null>(null);
  const currentFolder = useRef<string | null>(null);
  const folderRequest = useRef<Promise<void> | null>(null);
  const enteringFullscreen = useRef(false);
  const leavingFullscreen = useRef(false);
  const [folderTreeRevision, setFolderTreeRevision] = useState(0);
  const history = trail.items,
    historyIndex = trail.index;
  const request = useRef(0),
    photoRequest = useRef(0),
    photoPending = useRef(false),
    hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    drag = useRef<{ x: number; y: number; px: number; py: number } | null>(
      null,
    );
  const selectOnly = useCallback((id: string | null) => {
    setSelection(new Set(id === null ? [] : [id]));
  }, []);
  const adopt = useCallback(
    (next: ViewerListing, history: boolean | number = true) => {
      currentFolder.current = next.folder;
      setListing(next);
      setAddress(next.folder ?? "");
      setEditingAddress(false);
      selectOnly(next.selected);
      setQuery("");
      if (thumbnailGrid.current) thumbnailGrid.current.scrollTop = 0;
      tileToReveal.current = next.selected
        ? { id: next.selected, focus: false }
        : null;
      setPreviewReset((previous) => previous + 1);
      setCollapsed(new Set());
      if (next.folder) {
        recentCache.current = rememberRecentFolder(
          next.folder,
          recentCache.current,
        );
      }
      if (typeof history === "number") {
        setTrail((old) => ({ ...old, index: history }));
      } else if (history && next.folder) {
        setTrail((old) => {
          const kept = old.items.slice(0, old.index + 1);
          if (kept.at(-1) !== next.folder) kept.push(next.folder!);
          return { items: kept, index: kept.length - 1 };
        });
      }
    },
    [selectOnly],
  );
  const cancelPhoto = useCallback(() => {
    ++photoRequest.current;
    photoPending.current = false;
  }, []);
  const navigate = useCallback(
    (
      getListing: () => Promise<ViewerListing>,
      history: boolean | number = true,
    ) => {
      if (deleteBusy.current) return;
      cancelPhoto();
      const seq = ++request.current;
      setRecentMenu(null);
      setLoading(true);
      setError("");
      const pending = Promise.resolve()
        .then(getListing)
        .then((next) => {
          if (seq === request.current) adopt(next, history);
        })
        .catch((error) => {
          if (seq === request.current) setError(String(error));
        })
        .finally(() => {
          if (seq === request.current) {
            folderRequest.current = null;
            setLoading(false);
          }
        });
      folderRequest.current = pending;
      return pending;
    },
    [adopt, cancelPhoto],
  );
  const load = useCallback(
    (path?: string, history: boolean | number = true) =>
      navigate(() => viewer.load(path), history),
    [navigate],
  );
  useEffect(() => {
    let active = true;
    const seq = ++request.current;
    void viewer
      .load()
      .then((next) => {
        if (active && seq === request.current) adopt(next);
      })
      .catch((error) => {
        if (active && seq === request.current) setError(String(error));
      })
      .finally(() => {
        if (active && seq === request.current) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [adopt]);
  useEffect(() => {
    if (editingAddress) addressInput.current?.focus();
    else if (breadcrumbBar.current)
      breadcrumbBar.current.scrollLeft = breadcrumbBar.current.scrollWidth;
  }, [editingAddress, listing.folder]);
  const filtered = useMemo(
    () => orderedEntries(listing.entries, query),
    [listing.entries, query],
  );
  const groups = useMemo(() => {
    const map = new Map<string, ViewerEntry[]>();
    for (const entry of filtered) {
      const name = groupName(entry);
      const values = map.get(name) ?? [];
      values.push(entry);
      map.set(name, values);
    }
    const rank = (entries: ViewerEntry[]) =>
      entries[0]?.kind === "folder" ? 0 : entries[0]?.kind === "file" ? 2 : 1;
    return [...map.entries()].sort(
      ([a, aa], [b, bb]) => rank(aa) - rank(bb) || a.localeCompare(b),
    );
  }, [filtered]);
  const grid = useThumbnailWindow(
    thumbnailGrid,
    groups,
    collapsed,
    size,
    !cinema && !loading,
  );
  const prioritized = useMemo(
    () => [
      ...grid.sections.flatMap((section) =>
        section.rendered.slice(section.visibleStart, section.visibleEnd),
      ),
      ...grid.sections.flatMap((section) => [
        ...section.rendered.slice(0, section.visibleStart),
        ...section.rendered.slice(section.visibleEnd),
      ]),
    ],
    [grid.sections],
  );
  const previews = useThumbnailPreviews(
    !cinema && !loading && !deleting,
    prioritized,
    listing.folder,
    listing.generation,
    previewReset,
    setError,
  );
  const { start: startMarquee, preview: marquee } = useThumbnailMarquee(
    !cinema && !loading && !deleting && filtered.length > 0,
    grid.intersectImages,
    selection,
    setSelection,
  );
  const isMarqueeActive = marquee !== null;
  const displayedSelection = marquee?.ids ?? selection;
  const selected =
    selection.size === 1 ? selection.values().next().value : null;
  const selectedEntry = listing.entries.find((entry) => entry.id === selected);
  useLayoutEffect(() => {
    const target = tileToReveal.current;
    if (!target || cinema || loading || !thumbnailGrid.current) return;
    if (!grid.reveal(target.id) || !target.focus) {
      tileToReveal.current = null;
      return;
    }
    const tile = Array.from(
      thumbnailGrid.current.querySelectorAll<HTMLButtonElement>(
        "[data-viewer-folder-id]",
      ),
    ).find((button) => button.dataset.viewerFolderId === target.id);
    if (tile) {
      tileToReveal.current = null;
      tile.focus({ preventScroll: true });
    }
  }, [selection, cinema, loading, grid.reveal, grid.sections]);
  const images = useMemo(() => filtered.filter(isPicture), [filtered]);
  const loadPhoto = useFullscreenPreload(
    cinema && !deleting,
    images,
    selected ?? null,
    listing.generation,
  );
  const selectedImageIds = useMemo(() => {
    if (cinema)
      return image?.generation === listing.generation &&
        selectedEntry?.id === image.id &&
        isPicture(selectedEntry)
        ? [image.id]
        : [];
    return filtered
      .filter(
        (entry) =>
          isPicture(entry) &&
          selection.has(entry.id) &&
          !collapsed.has(groupName(entry)),
      )
      .map((entry) => entry.id);
  }, [
    cinema,
    image,
    listing.generation,
    selectedEntry,
    filtered,
    selection,
    collapsed,
  ]);
  const deleteBlocked =
    selectedImageIds.length > maxDeleteSelection
      ? `Select up to ${maxDeleteSelection} pictures to delete at once.`
      : selectedImageIds.length !== selection.size
        ? "Select only visible pictures to delete. Deselect any folders, other files or hidden items."
        : selectedImageIds.length === 0
          ? "Select pictures in the current view to delete them."
          : null;
  const leave = useCallback(async () => {
    if (leavingFullscreen.current) return;
    leavingFullscreen.current = true;
    cancelPhoto();
    setNotice("Leaving fullscreen…");
    try {
      await getCurrentWindow().setFullscreen(false);
      setCinema(false);
      setImage(null);
      setOriginalReady(null);
      setBrokenPreview(null);
      setZoomMenu(undefined);
      setZoom(1);
      setPan({ x: 0, y: 0 });
    } catch (error) {
      setError(String(error));
    } finally {
      leavingFullscreen.current = false;
      setNotice((current) =>
        current === "Leaving fullscreen…" ? "" : current,
      );
    }
  }, [cancelPhoto]);
  const show = useCallback(
    async (entry: ViewerEntry) => {
      if (deleteBusy.current || loading) return;
      if (leavingFullscreen.current) {
        setNotice("Leaving fullscreen…");
        return;
      }
      if (entry.kind === "folder") {
        await navigate(() => viewer.folder(entry.id, listing.generation));
        return;
      }
      if (!isPicture(entry)) {
        setError(
          "This file type is listed for reference. View JPG, JPEG, PNG, WebP or PSD images.",
        );
        return;
      }
      if (clipboardBusy.current === "paste" || enteringFullscreen.current) {
        setNotice(
          clipboardBusy.current === "paste"
            ? "Pasting files…"
            : "Opening fullscreen…",
        );
        return;
      }
      const seq = ++photoRequest.current;
      photoPending.current = true;
      setError("");
      try {
        const next = await loadPhoto(entry.id, listing.generation);
        if (seq !== photoRequest.current) return;
        if (!cinema) {
          enteringFullscreen.current = true;
          try {
            await getCurrentWindow().setFullscreen(true);
            if (seq !== photoRequest.current) {
              await getCurrentWindow().setFullscreen(false);
              return;
            }
          } finally {
            enteringFullscreen.current = false;
          }
        }
        setImage({ ...next, id: entry.id, generation: listing.generation });
        selectOnly(entry.id);
        setZoom(1);
        setPan({ x: 0, y: 0 });
        setCinema(true);
        setChrome(true);
      } catch (error) {
        if (seq === photoRequest.current) setError(String(error));
      } finally {
        if (seq === photoRequest.current) photoPending.current = false;
      }
    },
    [navigate, loading, cinema, listing.generation, loadPhoto, selectOnly],
  );
  const move = useCallback(
    (delta: number) => {
      const index = images.findIndex((entry) => entry.id === selected);
      const next =
        images[Math.max(0, Math.min(images.length - 1, index + delta))];
      if (next && next.id !== selected) void show(next);
    },
    [images, selected, show],
  );
  const requestDelete = useCallback(async () => {
    if (loading || isMarqueeActive || deleteBusy.current) return;
    const blocked =
      (leavingFullscreen.current
        ? "Wait for fullscreen to close, then try Delete again."
        : null) ??
      deleteBlocked ??
      (clipboardBusy.current === "paste"
        ? "Wait for the files to finish pasting, then try Delete again."
        : photoPending.current
          ? "Wait for the picture to finish opening, then try Delete again."
          : null);
    if (blocked) {
      if (selection.size) setError(blocked);
      return;
    }
    deleteBusy.current = true;
    setDeleting(true);
    setError("");
    setNotice("");
    const index = images.findIndex((entry) => entry.id === selected);
    const single = selectedImageIds.length === 1;
    const nextName =
      single && index >= 0
        ? (images[index + 1] ?? images[index - 1])?.name
        : undefined;
    try {
      const review = await viewer.deleteReview(
        selectedImageIds,
        listing.generation,
      );
      if (cinema && review.path !== image?.path) {
        setError(
          "The displayed picture changed. Reopen it from the folder before deleting.",
        );
        return;
      }
      const result = await viewer.recycle(review.token);
      ++request.current;
      ++photoRequest.current;
      photoPending.current = false;
      setListing(result.listing);
      const next = result.listing.entries.find(
        (entry) => entry.name === nextName && isPicture(entry),
      );
      selectOnly(next?.id ?? null);
      if (!cinema && next) tileToReveal.current = { id: next.id, focus: false };
      if (cinema) {
        if (next) {
          try {
            const nextImage = await viewer.image(
              next.id,
              result.listing.generation,
            );
            const decoded = new Image();
            decoded.src = imageSource(nextImage);
            await decoded.decode();
            setImage({
              ...nextImage,
              id: next.id,
              generation: result.listing.generation,
            });
            setZoom(1);
            setPan({ x: 0, y: 0 });
            setChrome(true);
          } catch (error) {
            await leave();
            setError(String(error));
          }
        } else {
          await leave();
          setImage(null);
        }
      }
      setNotice(
        result.count === 1
          ? `“${result.name}” moved to the Recycle Bin. You can restore it from Windows Recycle Bin.`
          : `${result.count} pictures moved to the Recycle Bin. You can restore them from Windows Recycle Bin.`,
      );
      const warning = [result.deleteWarning, result.refreshWarning]
        .filter(Boolean)
        .join(" ");
      if (warning) setError(warning);
    } catch (error) {
      setError(String(error));
    } finally {
      deleteBusy.current = false;
      setDeleting(false);
    }
  }, [
    deleteBlocked,
    selectedImageIds,
    loading,
    isMarqueeActive,
    images,
    selected,
    selection.size,
    listing.generation,
    selectOnly,
    cinema,
    image,
    leave,
  ]);
  const pasteInto = useCallback(
    async (folder: string, generation: number) => {
      clipboardBusy.current = "paste";
      cancelPhoto();
      setError("");
      setNotice("Pasting files…");
      try {
        const result = await viewer.pasteFiles(generation);
        while (folderRequest.current) await folderRequest.current;
        if (currentFolder.current === folder)
          await load(result.firstPath ?? folder, false);
        const destination =
          currentFolder.current === folder ? "" : ` into ${folder}`;
        setNotice(
          `${result.count} ${result.count === 1 ? "file" : "files"} pasted${destination}.`,
        );
        if (result.skipped)
          setError(
            `${result.skipped} skipped. ${result.firstError ?? ""}`.trim(),
          );
      } catch (error) {
        setNotice("");
        setError(String(error));
      } finally {
        clipboardBusy.current = null;
      }
    },
    [cancelPhoto, load],
  );
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        zoomMenu ||
        deleteBusy.current ||
        isMarqueeActive
      )
        return;
      if (
        event.target instanceof HTMLElement &&
        (event.target.isContentEditable ||
          event.target.closest("input,select,textarea"))
      )
        return;
      const shortcut = event.key.toLowerCase();
      if (
        !cinema &&
        !loading &&
        recentMenu === null &&
        listing.folder &&
        event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        !event.shiftKey &&
        (shortcut === "c" || shortcut === "v")
      ) {
        if (shortcut === "c" && !selection.size) return;
        event.preventDefault();
        if (event.repeat) return;
        if (clipboardBusy.current === "paste") {
          setNotice("Pasting files…");
          return;
        }
        if (shortcut === "v") {
          if (clipboardBusy.current === "copy") {
            queuedPaste.current = {
              folder: listing.folder,
              generation: listing.generation,
              sequence: request.current,
            };
            setNotice("Paste queued. Waiting for the copy to finish…");
          } else {
            void pasteInto(listing.folder, listing.generation);
          }
          return;
        }
        if (clipboardBusy.current === "copy") {
          setNotice(
            queuedPaste.current
              ? "Paste queued. Waiting for the copy to finish…"
              : "Copying files…",
          );
          return;
        }
        const files = filtered.filter(
          (entry) =>
            entry.kind !== "folder" &&
            selection.has(entry.id) &&
            !collapsed.has(groupName(entry)),
        );
        if (!files.length) {
          setNotice("");
          setError(
            "Select visible files to copy. Folders and hidden items are skipped.",
          );
          return;
        }
        clipboardBusy.current = "copy";
        const skipped = selection.size - files.length;
        setError("");
        setNotice("Copying files…");
        const copy = async () => {
          let copied = false;
          try {
            await viewer.copyFiles(
              files.map((entry) => entry.id),
              listing.generation,
            );
            copied = true;
          } catch (error) {
            if (!deleteBusy.current) {
              const pasteWasQueued = queuedPaste.current !== null;
              setNotice((current) =>
                current === "Copying files…" || pasteWasQueued ? "" : current,
              );
              setError(String(error));
            }
          } finally {
            const pending = queuedPaste.current;
            queuedPaste.current = null;
            clipboardBusy.current = null;
            if (copied && !deleteBusy.current) {
              if (pending && request.current === pending.sequence) {
                await pasteInto(pending.folder, pending.generation);
              } else {
                const message =
                  files.length === 1
                    ? `“${files[0].name}” copied to the clipboard.`
                    : `${files.length} files copied to the clipboard.`;
                setNotice((current) =>
                  current === "Copying files…" || pending
                    ? message +
                      (skipped
                        ? ` ${skipped} selected ${skipped === 1 ? "item" : "items"} skipped (folders or hidden items).`
                        : "")
                    : current,
                );
                if (pending)
                  setError(
                    "The folder changed before the queued paste. Press Ctrl+V in the destination folder.",
                  );
              }
            }
          }
        };
        void copy();
      } else if (event.key === "Delete") {
        event.preventDefault();
        if (!event.repeat && recentMenu === null) void requestDelete();
      } else if (event.key === "Escape" && (cinema || photoPending.current)) {
        event.preventDefault();
        void leave();
      } else if (event.key === "F11") {
        event.preventDefault();
        if (cinema) void leave();
        else if (selectedEntry) void show(selectedEntry);
      } else if (
        cinema &&
        ["ArrowLeft", "ArrowRight", "Home", "End", "+", "=", "-", "0"].includes(
          event.key,
        )
      ) {
        event.preventDefault();
        if (event.key === "ArrowLeft") move(-1);
        else if (event.key === "ArrowRight") move(1);
        else if (event.key === "Home" && images[0]) void show(images[0]);
        else if (event.key === "End" && images.at(-1))
          void show(images.at(-1)!);
        else if (event.key === "0") {
          setZoom(1);
          setPan({ x: 0, y: 0 });
        } else if (["+", "=", "-"].includes(event.key))
          zoomBy(
            event.key === "-" ? 1 / fullscreenZoom.step : fullscreenZoom.step,
          );
      } else if (
        !cinema &&
        !loading &&
        !photoPending.current &&
        recentMenu === null &&
        !event.repeat &&
        !event.isComposing &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        /^\p{L}$/u.test(event.key)
      ) {
        const letter = event.key.toLocaleLowerCase();
        const matches = filtered.filter(
          (entry) =>
            entry.kind === "folder" &&
            entry.name.toLocaleLowerCase().startsWith(letter),
        );
        if (!matches.length) return;
        const current = matches.findIndex((entry) => entry.id === selected);
        const entry = matches[(current + 1) % matches.length];
        event.preventDefault();
        tileToReveal.current = { id: entry.id, focus: true };
        setCollapsed((previous) => {
          const name = groupName(entry);
          if (!previous.has(name)) return previous;
          const expanded = new Set(previous);
          expanded.delete(name);
          return expanded;
        });
        selectOnly(entry.id);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [
    cinema,
    leave,
    move,
    selectedEntry,
    show,
    images,
    isMarqueeActive,
    recentMenu,
    requestDelete,
    loading,
    filtered,
    selected,
    selection,
    collapsed,
    listing.folder,
    pasteInto,
    listing.generation,
    selectOnly,
    zoomBy,
    zoomMenu,
  ]);
  useEffect(() => {
    const grid = thumbnailGrid.current;
    if (!grid) return;
    const resizeThumbnails = (event: WheelEvent) => {
      if (!event.ctrlKey || event.altKey || event.metaKey) return;
      event.preventDefault();
      if (!event.deltaY) return;
      const { min, max, step } = thumbnailSizeRange;
      setSize((current) =>
        Math.max(min, Math.min(max, current - Math.sign(event.deltaY) * step)),
      );
    };
    grid.addEventListener("wheel", resizeThumbnails, { passive: false });
    return () => grid.removeEventListener("wheel", resizeThumbnails);
  }, []);
  useEffect(() => {
    const view = fullscreenView.current;
    if (!cinema || !view) return;
    const wheel = (event: WheelEvent) => {
      if (!event.deltaY || event.altKey || event.metaKey) return;
      event.preventDefault();
      if (zoomMenu || deleteBusy.current || photoPending.current) return;
      if (event.ctrlKey) {
        zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12);
      } else {
        move(Math.sign(event.deltaY));
      }
    };
    view.addEventListener("wheel", wheel, { passive: false });
    return () => view.removeEventListener("wheel", wheel);
  }, [cinema, move, zoomBy, zoomMenu]);
  useEffect(() => {
    if (!cinema) return;
    hideTimer.current = setTimeout(() => setChrome(false), 1800);
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [cinema, image]);
  const reveal = () => {
    setChrome(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setChrome(false), 1800);
  };
  useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    },
    [],
  );
  const choose = async (directory: boolean) => {
    if (deleteBusy.current) return;
    try {
      const path = await open(
        directory
          ? {
              directory: true,
              multiple: false,
              title: "Choose a folder to browse",
            }
          : {
              multiple: false,
              title: "Open an image",
              filters: [
                {
                  name: "Images",
                  extensions: ["jpg", "jpeg", "png", "webp", "psd"],
                },
              ],
            },
      );
      if (typeof path === "string") await load(path);
    } catch (error) {
      setError(String(error));
    }
  };
  const travel = (delta: number) => {
    if (deleteBusy.current) return;
    const index = historyIndex + delta;
    if (index >= 0 && index < history.length) {
      void load(history[index], index);
    }
  };
  return (
    <div className={`image-viewer${cinema ? " iv-cinema" : ""}`}>
      <div
        className={`iv-browser${showFolders ? " iv-with-folders" : ""}`}
        hidden={cinema}
      >
        <header className="iv-address-row">
          <div className="iv-history-controls">
            <button
              aria-label="Back"
              disabled={loading || historyIndex <= 0}
              onClick={() => travel(-1)}
            >
              ←
            </button>
            <button
              aria-label="Forward"
              disabled={loading || historyIndex >= history.length - 1}
              onClick={() => travel(1)}
            >
              →
            </button>
            <button
              aria-label="Parent folder"
              disabled={loading || !listing.parent}
              onClick={() => void load(listing.parent!)}
            >
              ↑
            </button>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setRecentMenu(null);
              if (address.trim()) void load(address.trim());
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) {
                setRecentMenu(null);
                if (editingAddress) {
                  setEditingAddress(false);
                  setAddress(listing.folder ?? "");
                }
              }
            }}
            onKeyDown={(e) => {
              if (e.key !== "Escape") return;
              if (recentMenu !== null) {
                e.preventDefault();
                e.stopPropagation();
                setRecentMenu(null);
                recentButton.current?.focus();
              } else if (editingAddress) {
                e.preventDefault();
                e.stopPropagation();
                setEditingAddress(false);
                setAddress(listing.folder ?? "");
                editAddressButton.current?.focus();
              }
            }}
          >
            <span aria-hidden="true">📁</span>
            <input
              ref={addressInput}
              aria-label="Folder address"
              hidden={!!listing.folder && !editingAddress}
              placeholder="Open an image or choose a folder"
              value={address}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setAddress(e.target.value)}
            />
            {listing.folder && (
              <>
                {!editingAddress && (
                  <nav
                    ref={breadcrumbBar}
                    className="iv-breadcrumbs"
                    aria-label="Folder path"
                  >
                    {listing.breadcrumbs.map((location, index) => (
                      <button
                        key={location.path}
                        type="button"
                        title={location.path}
                        aria-current={
                          location.path === listing.folder
                            ? "location"
                            : undefined
                        }
                        disabled={loading || deleting}
                        onClick={() => {
                          if (location.path !== listing.folder)
                            void load(location.path);
                        }}
                      >
                        {index > 0 && <span aria-hidden="true">›</span>}
                        {location.name}
                      </button>
                    ))}
                  </nav>
                )}
                <button
                  ref={editAddressButton}
                  className="iv-edit-address"
                  aria-label="Edit folder address"
                  title="Type or paste a folder address"
                  type="button"
                  onClick={() => {
                    setRecentMenu(null);
                    setEditingAddress(true);
                    addressInput.current?.focus();
                  }}
                >
                  <span aria-hidden="true">✎</span>
                </button>
              </>
            )}
            <button
              aria-label="Refresh folder"
              disabled={loading || deleting || !listing.folder}
              type="button"
              onClick={() => {
                void load(listing.folder!, false);
                setFolderTreeRevision((revision) => revision + 1);
              }}
            >
              ⟳
            </button>
            <button
              ref={recentButton}
              className="iv-recent-toggle"
              aria-label="Recent folders"
              aria-controls="iv-recent-folders"
              aria-expanded={recentMenu !== null}
              type="button"
              onClick={() => {
                setRecentMenu(
                  recentMenu === null
                    ? [
                        ...new Set([
                          ...(readRecentFolders() ?? []),
                          ...recentCache.current,
                        ]),
                      ].slice(0, recentFoldersLimit)
                    : null,
                );
              }}
            >
              <span aria-hidden="true">▾</span>
            </button>
            <div
              id="iv-recent-folders"
              className="iv-recent-panel"
              hidden={recentMenu === null}
            >
              {recentMenu?.length ? (
                <ul aria-label="Recently opened folders">
                  {recentMenu.map((folder) => (
                    <li key={folder}>
                      <button
                        type="button"
                        title={folder}
                        aria-current={
                          folder === listing.folder ? "location" : undefined
                        }
                        onClick={() => {
                          setRecentMenu(null);
                          recentButton.current?.focus();
                          void load(folder);
                        }}
                      >
                        <span aria-hidden="true">📁</span>
                        <span>{folder}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>Folders you open will appear here.</p>
              )}
            </div>
          </form>
          <input
            className="iv-search"
            aria-label="Search folder"
            placeholder="Search this folder"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (thumbnailGrid.current) thumbnailGrid.current.scrollTop = 0;
            }}
          />
        </header>
        <div className="iv-tools">
          <button
            aria-pressed={showFolders}
            onClick={() => setShowFolders(!showFolders)}
          >
            Folders
          </button>
          <button onClick={() => void choose(false)} disabled={loading}>
            Open image…
          </button>
          <button onClick={() => void choose(true)} disabled={loading}>
            Open folder…
          </button>
          <button
            className="iv-delete"
            aria-label={
              selectedImageIds.length > 1 ? "Delete pictures" : "Delete picture"
            }
            title={
              deleteBlocked ??
              `Move ${selectedImageIds.length === 1 ? "selected picture" : `${selectedImageIds.length} selected pictures`} to Recycle Bin (Delete)`
            }
            disabled={loading || deleting || isMarqueeActive || !!deleteBlocked}
            onClick={() => void requestDelete()}
          >
            {deleting ? "Moving…" : "Delete"}
          </button>
          <label
            className="iv-size"
            title="Hold Ctrl and scroll over the thumbnails to resize them"
          >
            View{" "}
            <input
              aria-label="Thumbnail size"
              type="range"
              {...thumbnailSizeRange}
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
            />
          </label>
        </div>
        <FolderNavigator
          current={listing.folder}
          revision={folderTreeRevision}
          onOpen={(path) => void load(path)}
          hidden={!showFolders}
          onHide={() => setShowFolders(false)}
        />
        <main
          ref={thumbnailGrid}
          className="iv-files"
          aria-label="Image folder browser"
          onPointerDown={startMarquee}
          style={{ "--iv-tile-size": `${size}px` } as React.CSSProperties}
        >
          {loading ? (
            <div className="iv-empty" role="status">
              Opening folder…
            </div>
          ) : !listing.folder ? (
            <div className="iv-empty">
              <span aria-hidden="true">▧</span>
              <h1>Image Viewer</h1>
              <p>Open an image or a folder to start browsing.</p>
              <button onClick={() => void choose(false)}>Open image…</button>
              <p className="iv-hint">
                Double-click a picture for fullscreen. Escape returns here.
              </p>
            </div>
          ) : !filtered.length ? (
            <div className="iv-empty">
              {query ? "No files match your search." : "This folder is empty."}
            </div>
          ) : (
            <div className="iv-grid-surface" style={{ height: grid.height }}>
              {grid.sections.map(
                ({ name, entries, rendered, padding, top, rows }) => (
                  <section className="iv-group" key={name} style={{ top }}>
                    <button
                      className="iv-group-heading"
                      aria-expanded={!collapsed.has(name)}
                      onClick={() =>
                        setCollapsed((old) => {
                          const next = new Set(old);
                          if (next.has(name)) next.delete(name);
                          else next.add(name);
                          return next;
                        })
                      }
                    >
                      {collapsed.has(name) ? "›" : "⌃"} <strong>{name}</strong>
                      <span>{entries.length} items</span>
                    </button>
                    {rows > 0 && (
                      <div
                        className="iv-grid"
                        style={{
                          marginTop: padding,
                          gridTemplateColumns: `repeat(${grid.columns}, var(--iv-tile-size))`,
                        }}
                      >
                        {rendered.map((entry) => {
                          const key = previewKey(listing.folder, entry);
                          const preview = previews.get(key);
                          return (
                            <button
                              key={key}
                              className={`iv-tile iv-${entry.kind}${displayedSelection.has(entry.id) ? " selected" : ""}`}
                              data-viewer-image-id={
                                entry.kind === "image" || entry.kind === "psd"
                                  ? entry.id
                                  : undefined
                              }
                              data-viewer-folder-id={
                                entry.kind === "folder" ? entry.id : undefined
                              }
                              aria-label={entry.name}
                              aria-pressed={displayedSelection.has(entry.id)}
                              title={
                                preview?.error ??
                                `${entry.name}\n${entry.kind === "folder" ? "Folder" : bytes(entry.bytes)}`
                              }
                              onClick={(event) => {
                                if (deleteBusy.current) return;
                                if (!event.ctrlKey) {
                                  selectOnly(entry.id);
                                  return;
                                }
                                setSelection((previous) => {
                                  const next = new Set(previous);
                                  if (next.has(entry.id)) next.delete(entry.id);
                                  else next.add(entry.id);
                                  return next;
                                });
                              }}
                              onDoubleClick={(event) => {
                                if (!event.ctrlKey) void show(entry);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" && !e.ctrlKey) {
                                  e.preventDefault();
                                  void show(entry);
                                }
                              }}
                            >
                              <span className="iv-thumb">
                                {entry.kind === "folder" ? (
                                  <span
                                    className="iv-folder-mosaic"
                                    aria-hidden="true"
                                  >
                                    {preview?.folderImages?.map(
                                      (data, index) => (
                                        <img
                                          key={index}
                                          src={data}
                                          alt=""
                                          draggable={false}
                                        />
                                      ),
                                    )}
                                  </span>
                                ) : preview?.data ? (
                                  <img
                                    src={preview.data}
                                    alt={entry.name}
                                    draggable={false}
                                  />
                                ) : (
                                  <span
                                    className={`iv-file-icon ${entry.kind}`}
                                  >
                                    {entry.kind === "image"
                                      ? preview?.error
                                        ? "!"
                                        : "▧"
                                      : entry.extension || "FILE"}
                                  </span>
                                )}
                              </span>
                              <span className="iv-file-name">{entry.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </section>
                ),
              )}
            </div>
          )}
          {marquee && (
            <div
              className="iv-marquee"
              style={marquee.rectangle}
              aria-hidden="true"
            />
          )}
        </main>
        <footer className="iv-status">
          <span>
            {listing.entries.length} items
            {isMarqueeActive || displayedSelection.size > 1
              ? ` · ${displayedSelection.size} selected`
              : selectedEntry
                ? ` · ${selectedEntry.name} · ${bytes(selectedEntry.bytes)}`
                : ""}
          </span>
          <span>
            Drag to select · Ctrl+drag to add · Double-click for fullscreen
          </span>
        </footer>
      </div>
      {cinema && image && (
        <div
          ref={fullscreenView}
          className="iv-fullscreen"
          onMouseMove={reveal}
          onContextMenu={(event) => {
            event.preventDefault();
            if (!deleteBusy.current && !photoPending.current)
              setZoomMenu({ x: event.clientX, y: event.clientY });
          }}
        >
          <div
            className="iv-stage"
            aria-label="Fullscreen image"
            onDoubleClick={() => void leave()}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              drag.current = {
                x: e.clientX,
                y: e.clientY,
                px: pan.x,
                py: pan.y,
              };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (drag.current)
                setPan({
                  x: drag.current.px + e.clientX - drag.current.x,
                  y: drag.current.py + e.clientY - drag.current.y,
                });
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
          >
            <img
              src={
                !image.previewOnly &&
                (brokenPreview === image || (zoomed && originalReady === image))
                  ? convertFileSrc(image.path)
                  : imageSource(image)
              }
              alt={image.name}
              draggable={false}
              style={{
                transform: `translate(${pan.x}px,${pan.y}px) scale(${zoom})`,
              }}
              onError={(event) => {
                if (
                  !image.previewOnly &&
                  image.preview &&
                  event.currentTarget.src === image.preview.data
                ) {
                  setBrokenPreview(image);
                } else {
                  setError(
                    "This image could not be displayed. Press Escape to return to the folder.",
                  );
                }
              }}
            />
          </div>
          <div className={`iv-cinema-controls${chrome ? " visible" : ""}`}>
            <span>
              {image.name}{" "}
              <small>
                {image.width} × {image.height}
              </small>
            </span>
            <button
              aria-label="Previous image"
              disabled={images.findIndex((e) => e.id === selected) <= 0}
              onClick={() => move(-1)}
            >
              ←
            </button>
            <button
              aria-label="Next image"
              disabled={
                images.findIndex((e) => e.id === selected) >= images.length - 1
              }
              onClick={() => move(1)}
            >
              →
            </button>
            <button
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
            >
              Fit
            </button>
            <button aria-label="Exit full screen" onClick={() => void leave()}>
              Exit fullscreen · Esc
            </button>
            <button
              className="iv-delete"
              aria-label="Delete picture"
              disabled={deleting || !!deleteBlocked}
              onClick={() => void requestDelete()}
            >
              {deleting ? "Moving…" : "Delete"}
            </button>
          </div>
          {zoomMenu && (
            <ActionsMenu
              name="Zoom"
              position={zoomMenu}
              includeFitScreen={false}
              onClose={() => setZoomMenu(undefined)}
              actions={[
                {
                  label: "Zoom In",
                  disabled: zoom >= fullscreenZoom.max,
                  run: () => zoomBy(fullscreenZoom.step),
                },
                {
                  label: "Zoom Out",
                  disabled: zoom <= fullscreenZoom.min,
                  run: () => zoomBy(1 / fullscreenZoom.step),
                },
              ]}
            />
          )}
        </div>
      )}
      {notice && (
        <div className="iv-notice" role="status">
          <span>{notice}</span>
          <button
            aria-label="Dismiss notification"
            onClick={() => setNotice("")}
          >
            ×
          </button>
        </div>
      )}
      {error && (
        <div className="iv-error" role="alert">
          <span>{error}</span>
          <button aria-label="Dismiss message" onClick={() => setError("")}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}
