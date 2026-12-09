import { userMessage } from "../../services/errors";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { FitScreenContext } from "../portrait-size/FitScreenContext";
import { pickThumbnail } from "../../services/thumbnails";
import {
  clampTransform,
  drawPhoto,
  faceTransform,
  drawThumbnail,
  freshTransform,
  OUTPUT,
  PADDING,
  PORTRAIT_RATIO,
  RATIO_LABEL,
  type Transform,
} from "./geometry";
import {
  importPhoto,
  loadPhoto,
  releasePhoto,
  type DraftCrop,
  type Imported,
  type ImportRequest,
} from "./service";
import "./thumbnail.css";
import { ZoomPercentage } from "./ZoomPercentage";
import { PHOTO_FORMATS } from "../../services/photoFormats";
import { draggingOut } from "../portrait-drag/dragOut";

interface Props {
  portraitId?: string;
  photoId?: string;
  initial?: DraftCrop;
  onClose: () => void;
  onDone: (draft: DraftCrop) => Promise<void>;
  transferDraft?: boolean;
}
type Loaded = { image: Imported; bitmap: HTMLImageElement };
export function ThumbnailAdjuster({
  portraitId,
  photoId,
  initial,
  onClose,
  onDone,
  transferDraft = false,
}: Props) {
  const fitOnScreen = useContext(FitScreenContext);
  const dialog = useRef<HTMLDialogElement>(null),
    workspace = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    preview = useRef<HTMLCanvasElement>(null);
  const active = useRef(true),
    pending = useRef(false),
    owned = useRef<Loaded | null>(null),
    transferred = useRef(false);
  const [loaded, setLoaded] = useState<Loaded | null>(null),
    [transform, setTransform] = useState(freshTransform);
  const [busy, setBusy] = useState(false),
    [saving, setSaving] = useState(false),
    [error, setError] = useState("");
  const [dimensions, setDimensions] = useState({ width: 500, height: 500 });
  const [context, setContext] = useState<{ x: number; y: number } | null>(null);
  const contextButton = useRef<HTMLButtonElement>(null);
  const initialRequest = useRef({ portraitId, photoId, initial });
  const importKind = useRef<string | null>(null),
    queuedPaste = useRef(false);
  const current = useRef({ loaded, transform, dimensions });
  const drag = useRef<{
    x: number;
    y: number;
    t: Transform;
    handle: string | null;
    width: number;
    height: number;
  } | null>(null);
  useLayoutEffect(() => {
    current.current = { loaded, transform, dimensions };
  });
  function dispose(value: Loaded) {
    value.bitmap.src = "";
    void releasePhoto(value.image.token).catch((e) =>
      console.error("Draft cleanup:", e),
    );
  }
  async function receive(request: ImportRequest, previous?: Transform) {
    if (pending.current) {
      if (request.kind === "clipboard" && importKind.current === "existing")
        queuedPaste.current = true;
      return;
    }
    importKind.current = request.kind;
    pending.current = true;
    setBusy(true);
    setError("");
    setContext(null);
    let imported: Imported | null = null;
    try {
      imported = await importPhoto(request);
      if (!imported) return;
      const bitmap = await loadPhoto(imported.preview);
      const next = { image: imported, bitmap };
      if (!active.current) {
        dispose(next);
        return;
      }
      if (owned.current) dispose(owned.current);
      owned.current = next;
      setLoaded(next);
      setTransform(
        clampTransform(
          imported,
          previous ??
            imported.transform ??
            (imported.face
              ? faceTransform(imported, imported.face)
              : freshTransform()),
        ),
      );
    } catch (e) {
      if (imported)
        void releasePhoto(imported.token).catch((cleanup) =>
          console.error("Draft cleanup:", cleanup),
        );
      if (active.current) setError(userMessage(e));
    } finally {
      pending.current = false;
      importKind.current = null;
      if (active.current) {
        setBusy(false);
        workspace.current?.focus();
        if (queuedPaste.current) {
          queuedPaste.current = false;
          void receive({ kind: "clipboard" });
        }
      }
    }
  }
  useEffect(() => {
    active.current = true;
    const previous = document.activeElement;
    const node = dialog.current;
    node?.showModal();
    workspace.current?.focus();
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) setDimensions({ width: rect.width, height: rect.height });
    });
    if (workspace.current) observer.observe(workspace.current);
    // Start outside the StrictMode setup/cleanup probe; only the active mount imports.
    const timer = window.setTimeout(() => {
      const start = initialRequest.current;
      if (start.initial || start.portraitId || start.photoId)
        void receive(
          {
            kind: "existing",
            token: start.initial?.image.token,
            portraitId: start.portraitId,
            photoId: start.photoId,
          },
          start.initial?.transform,
        );
    }, 0);
    return () => {
      active.current = false;
      clearTimeout(timer);
      observer.disconnect();
      node?.close();
      if (owned.current) {
        if (!transferred.current) dispose(owned.current);
        else owned.current.bitmap.src = "";
        owned.current = null;
      }
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus();
    };
  }, []);
  useEffect(() => {
    contextButton.current?.focus();
  }, [context]);
  function update(change: Partial<Transform>) {
    const image = current.current.loaded?.image;
    if (image && !pending.current)
      setTransform((t) => clampTransform(image, { ...t, ...change }));
  }
  function frameRect(t = transform) {
    const height =
      Math.max(
        1,
        Math.min(
          dimensions.height - 76,
          (dimensions.width - 64) / PORTRAIT_RATIO,
        ),
      ) * t.frame;
    const width = height * PORTRAIT_RATIO;
    return {
      width,
      height,
      left: (dimensions.width - width) / 2,
      top: (dimensions.height - height) / 2 + 10,
    };
  }
  const frame = frameRect();
  useEffect(() => {
    const node = workspace.current;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      if (pending.current) return;
      const value = current.current;
      if (value.loaded)
        setTransform((t) =>
          clampTransform(value.loaded!.image, {
            ...t,
            zoom: t.zoom * Math.exp(-e.deltaY * 0.0015),
          }),
        );
    };
    node?.addEventListener("wheel", wheel, { passive: false });
    return () => node?.removeEventListener("wheel", wheel);
  }, []);
  useLayoutEffect(() => {
    if (!loaded || !canvas.current || !preview.current) return;
    const c = canvas.current,
      ctx = c.getContext("2d");
    if (!ctx) return;
    const dpi = window.devicePixelRatio || 1;
    c.width = Math.round(dimensions.width * dpi);
    c.height = Math.round(dimensions.height * dpi);
    ctx.scale(dpi, dpi);
    ctx.fillStyle = "#292a29";
    ctx.fillRect(0, 0, dimensions.width, dimensions.height);
    ctx.fillStyle = PADDING;
    ctx.fillRect(frame.left, frame.top, frame.width, frame.height);
    drawPhoto(
      ctx,
      loaded.bitmap,
      loaded.image,
      transform,
      frame.width,
      frame.height,
      frame.left,
      frame.top,
    );
    ctx.fillStyle = "#11111199";
    ctx.fillRect(0, 0, dimensions.width, frame.top);
    ctx.fillRect(
      0,
      frame.top + frame.height,
      dimensions.width,
      dimensions.height - frame.top - frame.height,
    );
    ctx.fillRect(0, frame.top, frame.left, frame.height);
    ctx.fillRect(
      frame.left + frame.width,
      frame.top,
      dimensions.width - frame.left - frame.width,
      frame.height,
    );
    drawThumbnail(preview.current, loaded.bitmap, loaded.image, transform);
  }, [
    loaded,
    transform,
    dimensions,
    frame.height,
    frame.width,
    frame.left,
    frame.top,
  ]);
  async function choose() {
    if (pending.current) return;
    try {
      const path = await pickThumbnail();
      if (path) await receive({ kind: "file", path });
      else workspace.current?.focus();
    } catch (e) {
      setError(userMessage(e));
    }
  }
  async function importFile(file: File | undefined) {
    if (!file) {
      setError(`Drop a ${PHOTO_FORMATS} photo here.`);
      return;
    }
    if (file.size > 32 * 1024 * 1024) {
      setError("Choose an image up to 32 MB.");
      return;
    }
    try {
      await receive({
        kind: "bytes",
        bytes: Array.from(new Uint8Array(await file.arrayBuffer())),
      });
    } catch (e) {
      setError(userMessage(e));
    }
  }
  function close() {
    if (!pending.current) onClose();
  }
  async function done() {
    if (pending.current || !loaded) return;
    pending.current = true;
    setSaving(true);
    setError("");
    try {
      await onDone({ image: loaded.image, transform });
      transferred.current = transferDraft;
      onClose();
    } catch (e) {
      setError(userMessage(e));
    } finally {
      pending.current = false;
      if (active.current) setSaving(false);
    }
  }
  const blocked = busy || saving;
  return (
    <dialog
      ref={dialog}
      className="thumbnail-adjuster"
      aria-label="Adjust Thumbnail Photo"
      onKeyDown={(e) => {
        if (e.key !== "Tab" || e.defaultPrevented) return;
        const controls = Array.from(
          e.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled),input:not(:disabled),[tabindex="0"]',
          ),
        ).filter(
          (el) =>
            el.getClientRects().length > 0 && !el.closest("fieldset:disabled"),
        );
        const first = controls[0],
          last = controls.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (context) {
          setContext(null);
          workspace.current?.focus();
        } else close();
      }}
    >
      <header className="crop-heading">
        <div>
          <h2>Adjust Thumbnail Photo</h2>
          <p>
            Crop and position your photo to fit the portrait thumbnail (
            {RATIO_LABEL}).
          </p>
        </div>
        <button
          type="button"
          aria-label="Close thumbnail editor"
          disabled={blocked}
          onClick={close}
        >
          ×
        </button>
      </header>
      <div className="crop-body">
        <div className="crop-left">
          <div
            ref={workspace}
            className="crop-workspace"
            tabIndex={0}
            role="region"
            aria-label="Photo workspace. Press Control V to paste an image"
            aria-busy={blocked}
            onContextMenu={(e) => {
              e.preventDefault();
              const r = e.currentTarget.getBoundingClientRect();
              setContext({
                x: Math.max(
                  8,
                  Math.min(e.clientX - r.left, dimensions.width - 188),
                ),
                y: Math.max(
                  8,
                  Math.min(
                    e.clientY - r.top,
                    dimensions.height - (fitOnScreen ? 88 : 44),
                  ),
                ),
              });
            }}
            onKeyDown={(e) => {
              if (e.target !== e.currentTarget) return;
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
                e.preventDefault();
                if (!e.repeat) void receive({ kind: "clipboard" });
                return;
              }
              if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
                e.preventDefault();
                setContext({ x: 24, y: 24 });
                return;
              }
              const arrows: Record<string, [number, number]> = {
                ArrowLeft: [-1, 0],
                ArrowRight: [1, 0],
                ArrowUp: [0, -1],
                ArrowDown: [0, 1],
              };
              const direction = arrows[e.key];
              if (direction) {
                e.preventDefault();
                const step = e.shiftKey ? 10 : 1;
                update({
                  x: transform.x + (direction[0] * step) / frame.width,
                  y: transform.y + (direction[1] * step) / frame.height,
                });
              }
            }}
            onPaste={(e) => {
              if (e.target !== e.currentTarget) return;
              e.preventDefault();
              if (!pending.current) void receive({ kind: "clipboard" });
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = "copy";
            }}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              // Copies dragged out of this window are not replacement photos.
              if (!draggingOut()) void importFile(e.dataTransfer.files[0]);
            }}
            onPointerDown={(e) => {
              if (
                e.button !== 0 ||
                blocked ||
                (e.target instanceof HTMLElement && e.target.closest("button"))
              )
                return;
              workspace.current?.focus();
              setContext(null);
              if (!loaded) return;
              const handle =
                e.target instanceof HTMLElement
                  ? (e.target.dataset.handle ?? null)
                  : null;
              drag.current = {
                x: e.clientX,
                y: e.clientY,
                t: transform,
                handle,
                width: frame.width,
                height: frame.height,
              };
              e.currentTarget.setPointerCapture(e.pointerId);
              e.preventDefault();
            }}
            onPointerMove={(e) => {
              const start = drag.current;
              if (!start || !loaded || blocked) return;
              const dx = e.clientX - start.x,
                dy = e.clientY - start.y;
              if (start.handle) {
                const sx = start.handle.includes("e") ? 1 : -1,
                  sy = start.handle.includes("s") ? 1 : -1;
                const factor = Math.max(
                  0.1,
                  1 + ((sx * dx) / start.width + (sy * dy) / start.height),
                );
                const nextFrame = Math.max(
                    0.35,
                    Math.min(1, start.t.frame * factor),
                  ),
                  ratio = nextFrame / start.t.frame;
                setTransform(
                  clampTransform(loaded.image, {
                    ...start.t,
                    frame: nextFrame,
                    zoom: start.t.zoom / ratio,
                    x: start.t.x / ratio,
                    y: start.t.y / ratio,
                  }),
                );
              } else
                setTransform(
                  clampTransform(loaded.image, {
                    ...start.t,
                    x: start.t.x + dx / start.width,
                    y: start.t.y + dy / start.height,
                  }),
                );
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
            onLostPointerCapture={() => {
              drag.current = null;
            }}
          >
            {loaded ? (
              <>
                <canvas
                  ref={canvas}
                  className="crop-photo-canvas"
                  aria-hidden="true"
                />
                <div
                  className="crop-frame"
                  style={{
                    width: frame.width,
                    height: frame.height,
                    left: frame.left,
                    top: frame.top,
                  }}
                >
                  <span className="crop-ratio">{RATIO_LABEL}</span>
                  <div className="crop-thirds" />
                  {["nw", "ne", "sw", "se"].map((c) => (
                    <span
                      key={c}
                      className={`crop-handle ${c}`}
                      data-handle={c}
                    />
                  ))}
                </div>
              </>
            ) : (
              <div className="crop-empty">
                <strong>Paste your screenshot here</strong>
                <span>Press Ctrl+V, or drop an image</span>
                <button
                  type="button"
                  disabled={blocked}
                  onClick={() => void receive({ kind: "clipboard" })}
                >
                  Paste image
                </button>
              </div>
            )}
            {context && (
              <div
                role="menu"
                aria-label="Photo workspace actions"
                className="crop-paste-menu"
                style={{ left: context.x, top: context.y }}
                onKeyDown={(event) => {
                  if (!["ArrowDown", "ArrowUp", "Tab"].includes(event.key))
                    return;
                  event.preventDefault();
                  const buttons = Array.from(
                    event.currentTarget.querySelectorAll<HTMLButtonElement>(
                      "button:not(:disabled)",
                    ),
                  );
                  const index = buttons.indexOf(
                    document.activeElement as HTMLButtonElement,
                  );
                  buttons[
                    (index +
                      (event.key === "ArrowUp" || event.shiftKey ? -1 : 1) +
                      buttons.length) %
                      buttons.length
                  ]?.focus();
                }}
              >
                <button
                  ref={contextButton}
                  type="button"
                  role="menuitem"
                  disabled={blocked}
                  onClick={() => void receive({ kind: "clipboard" })}
                >
                  Paste image
                </button>
                {fitOnScreen && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setContext(null);
                      fitOnScreen();
                      workspace.current?.focus({ preventScroll: true });
                    }}
                  >
                    Fit on Screen
                  </button>
                )}
              </div>
            )}
            {blocked && (
              <div className="crop-working" role="status">
                {saving ? "Saving thumbnail…" : "Loading image…"}
              </div>
            )}
          </div>
          <div className="crop-import">
            <span>Drag to position · Scroll to zoom</span>
            <button
              type="button"
              disabled={blocked}
              onClick={() => void receive({ kind: "clipboard" })}
            >
              Paste image
            </button>
            <button
              type="button"
              disabled={blocked}
              onClick={() => void choose()}
            >
              Choose image
            </button>
          </div>
        </div>
        <aside className="crop-settings">
          <div className="crop-preview">
            <strong>Thumbnail Preview</strong>
            <p>This is how it will appear in the grid.</p>
            <div
              className={`crop-preview-image ${loaded ? "thumbnail-image" : ""}`}
              style={{ aspectRatio: PORTRAIT_RATIO }}
            >
              {loaded ? (
                <canvas
                  ref={preview}
                  width={OUTPUT.width}
                  height={OUTPUT.height}
                  aria-label="Live thumbnail preview"
                />
              ) : (
                <span>No image yet</span>
              )}
            </div>
          </div>
          <fieldset disabled={blocked || !loaded}>
            <label className="crop-zoom-label" htmlFor="crop-zoom">
              Zoom
            </label>
            <div className="crop-zoom">
              <span aria-hidden="true">⌕</span>
              <input
                id="crop-zoom"
                aria-label="Zoom"
                type="range"
                min="100"
                max="800"
                step="1"
                value={Math.round(transform.zoom * 100)}
                onChange={(e) => update({ zoom: Number(e.target.value) / 100 })}
              />
              <label>
                <ZoomPercentage
                  value={Math.round(transform.zoom * 100)}
                  onChange={(value) => update({ zoom: value / 100 })}
                />
                %
              </label>
            </div>
            <div className="crop-fit">
              <span>Fit</span>
              <div>
                {(["fit", "fill"] as const).map((mode) => (
                  <button
                    type="button"
                    key={mode}
                    aria-pressed={transform.mode === mode}
                    onClick={() => update({ mode, zoom: 1, x: 0, y: 0 })}
                  >
                    {mode === "fit" ? "Fit" : "Fill"}
                  </button>
                ))}
              </div>
            </div>
            <div className="crop-tools">
              {[
                {
                  label: "Rotate Left",
                  icon: "↶",
                  change: { rotation: transform.rotation - 90 },
                },
                {
                  label: "Rotate Right",
                  icon: "↷",
                  change: { rotation: transform.rotation + 90 },
                },
                {
                  label: "Flip Horizontal",
                  icon: "◀│▶",
                  change: { flipX: !transform.flipX },
                },
                {
                  label: "Flip Vertical",
                  icon: "⇵",
                  change: { flipY: !transform.flipY },
                },
              ].map((tool) => (
                <label key={tool.label}>
                  <button
                    type="button"
                    aria-label={tool.label}
                    aria-pressed={
                      tool.label.startsWith("Flip")
                        ? tool.label === "Flip Horizontal"
                          ? transform.flipX
                          : transform.flipY
                        : undefined
                    }
                    onClick={() => update(tool.change)}
                  >
                    {tool.icon}
                  </button>
                  <span>{tool.label}</span>
                </label>
              ))}
            </div>
            <div className="crop-colour" aria-label="Photo colour adjustments">
              <div className="crop-colour-heading">
                <strong>Photo colour</strong>
                <button
                  type="button"
                  onClick={() =>
                    update({ hue: 0, saturation: 100, brightness: 100 })
                  }
                >
                  Reset colour
                </button>
              </div>
              {(
                [
                  { label: "Hue", key: "hue", min: -180, max: 180, unit: "°" },
                  {
                    label: "Saturation",
                    key: "saturation",
                    min: 0,
                    max: 200,
                    unit: "%",
                  },
                  {
                    label: "Brightness",
                    key: "brightness",
                    min: 0,
                    max: 200,
                    unit: "%",
                  },
                ] as const
              ).map(({ label, key, min, max, unit }) => (
                <label className="crop-colour-control" key={key}>
                  <span>{label}</span>
                  <input
                    aria-label={label}
                    type="range"
                    min={min}
                    max={max}
                    step="1"
                    value={transform[key]}
                    onChange={(event) =>
                      update({ [key]: Number(event.target.value) })
                    }
                  />
                  <output>
                    {transform[key]}
                    {unit}
                  </output>
                </label>
              ))}
            </div>
            <button
              type="button"
              className="crop-reset"
              onClick={() =>
                setTransform((value) => ({
                  ...freshTransform(),
                  hue: value.hue,
                  saturation: value.saturation,
                  brightness: value.brightness,
                }))
              }
            >
              ↶ <span>Reset Crop</span>
            </button>
          </fieldset>
        </aside>
      </div>
      {error && (
        <p className="crop-error" role="alert">
          {error}
        </p>
      )}
      <footer className="crop-footer">
        <button type="button" disabled={blocked} onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          className="primary"
          disabled={!loaded || blocked}
          onClick={() => void done()}
        >
          {saving ? "Saving…" : "Done"}
        </button>
      </footer>
    </dialog>
  );
}
