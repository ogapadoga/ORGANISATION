import { userMessage } from "../../services/errors";
import { useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { Modal } from "../../components/Modal";
import type { Portrait } from "../../types/domain";
import type { Tag, TagSnapshot } from "./types";
import { basicPresets } from "./types";
import { tagsApi } from "./service";
import {
  resolveTheme,
  themeFields,
  themeFonts,
  themeStyle,
  themeRatio,
  type ThemeValues,
} from "./themes";
import { ThemeMotif } from "./ThemeMotif";
import { RoomBackdrop } from "./RoomBackdrop";
import { PHOTO_FILTER, PHOTO_FORMATS } from "../../services/photoFormats";

export function ThemeEditor({
  tag,
  data,
  people,
  onClose,
  onSaved,
  mode = "theme",
}: {
  tag: Tag;
  data: TagSnapshot;
  people: Portrait[];
  onClose: () => void;
  onSaved: () => Promise<unknown>;
  mode?: "theme" | "background";
}) {
  const [draft, setDraft] = useState(tag);
  const [preset, setPreset] = useState(tag.themeId);
  const [copyFrom, setCopyFrom] = useState("");
  const [presetName, setPresetName] = useState("");
  const [group, setGroup] = useState("Page");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const drag = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const theme = resolveTheme(draft, data.presets);
  const v = theme.values;
  const change = (key: keyof ThemeValues, value: string | number | boolean) =>
    setDraft((d) => ({ ...d, overrides: { ...d.overrides, [key]: value } }));
  async function chooseBackground() {
    setError("");
    try {
      const path = await open({
        multiple: false,
        directory: false,
        title: "Choose a Room background",
        filters: [PHOTO_FILTER],
      });
      if (!path) return;
      setBusy(true);
      const name = await tagsApi.importBackground(path);
      setDraft((current) => ({
        ...current,
        overrides: {
          ...current.overrides,
          backgroundImage: name,
          backgroundX: 50,
          backgroundY: 50,
          backgroundZoom: 100,
        },
      }));
    } catch (cause) {
      setError(userMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  async function savePreset(name: string) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await tagsApi.savePreset(name, theme.id, { ...v });
      await onSaved();
      setPresetName("");
      setNotice(`Saved “${name}” to your local presets.`);
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={`${mode === "background" ? "Background" : "Theme"} · ${tag.name}`}
      className="theme-editor"
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <p className="theme-editor-intro">
        {mode === "background"
          ? "Choose an image, then drag it or use the controls to frame your Room. Preview before saving."
          : "Shape this collection. Preview changes here, then save when you’re ready."}
      </p>
      {mode === "theme" && (
        <fieldset className="theme-editor-presets" disabled={busy}>
          <label>
            Preset
            <select
              aria-label="Preset"
              value={preset}
              onChange={(e) => setPreset(e.target.value)}
            >
              {basicPresets.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
              {data.presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <button
            onClick={() =>
              setDraft((d) => ({ ...d, themeId: preset, overrides: {} }))
            }
          >
            Apply preset
          </button>
          <button onClick={() => setDraft((d) => ({ ...d, overrides: {} }))}>
            Reset to preset
          </button>
          <label>
            Copy theme from
            <select
              aria-label="Copy theme from"
              value={copyFrom}
              onChange={(e) => setCopyFrom(e.target.value)}
            >
              <option value="">Choose another collection</option>
              {data.tags
                .filter((t) => t.id !== tag.id)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </select>
          </label>
          <button
            disabled={!copyFrom}
            onClick={() => {
              const t = data.tags.find((t) => t.id === copyFrom);
              if (t) {
                setDraft((d) => ({
                  ...d,
                  themeId: t.themeId,
                  overrides: { ...t.overrides },
                }));
                setPreset(t.themeId);
              }
            }}
          >
            Copy theme
          </button>
        </fieldset>
      )}
      <div className="theme-editor-body">
        <section className="theme-editor-controls" aria-label="Theme options">
          {mode === "theme" && (
            <nav aria-label="Theme option groups">
              {[...new Set(themeFields.map((f) => f.group))].map((g) => (
                <button
                  key={g}
                  aria-pressed={g === group}
                  onClick={() => setGroup(g)}
                >
                  {g}
                </button>
              ))}
            </nav>
          )}
          {(group === "Page" || mode === "background") && (
            <div className="room-background-editor">
              <span className="room-background-label">Background image</span>
              <div className="room-background-actions">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void chooseBackground()}
                >
                  {v.backgroundImage ? "Replace image…" : "Choose image…"}
                </button>
                {v.backgroundImage && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => change("backgroundImage", "")}
                  >
                    Remove image
                  </button>
                )}
              </div>
              {v.backgroundImage && (
                <div
                  className="room-background-crop"
                  style={themeStyle(v, data.backgroundRoot)}
                  role="img"
                  aria-label="Background crop preview. Drag to reposition the image."
                  onPointerDown={(event) => {
                    if (busy) return;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    drag.current = {
                      x: event.clientX,
                      y: event.clientY,
                      left: v.backgroundX,
                      top: v.backgroundY,
                    };
                  }}
                  onPointerMove={(event) => {
                    const start = drag.current;
                    if (!start) return;
                    const box = event.currentTarget.getBoundingClientRect();
                    const x = Math.max(
                      0,
                      Math.min(
                        100,
                        Math.round(
                          start.left -
                            ((event.clientX - start.x) * 100) / box.width,
                        ),
                      ),
                    );
                    const y = Math.max(
                      0,
                      Math.min(
                        100,
                        Math.round(
                          start.top -
                            ((event.clientY - start.y) * 100) / box.height,
                        ),
                      ),
                    );
                    setDraft((current) => ({
                      ...current,
                      overrides: {
                        ...current.overrides,
                        backgroundX: x,
                        backgroundY: y,
                      },
                    }));
                  }}
                  onPointerUp={() => {
                    drag.current = null;
                  }}
                  onPointerCancel={() => {
                    drag.current = null;
                  }}
                >
                  <RoomBackdrop
                    values={v}
                    backgroundRoot={data.backgroundRoot}
                  />
                  <span
                    className="room-background-crop-crosshair"
                    aria-hidden="true"
                  />
                </div>
              )}
              <small>
                {PHOTO_FORMATS} · up to 32 MB (RAW 128 MB). The app keeps its
                own copy.
              </small>
            </div>
          )}
          <fieldset disabled={busy} className="theme-editor-fields">
            {themeFields
              .filter((f) =>
                mode === "background"
                  ? f.group === "Page" &&
                    [
                      "background",
                      "backgroundX",
                      "backgroundY",
                      "backgroundZoom",
                      "backgroundDim",
                    ].includes(f.key)
                  : f.group === group,
              )
              .map((f) => (
                <label
                  key={f.key}
                  className={`theme-field theme-field-${f.type}`}
                >
                  <span>{f.label}</span>
                  {f.type === "select" ? (
                    <select
                      aria-label={f.label}
                      value={String(v[f.key])}
                      onChange={(e) => change(f.key, e.target.value)}
                    >
                      {f.options!.map((o) => (
                        <option key={o} value={o}>
                          {themeFonts[o]?.label ?? o}
                        </option>
                      ))}
                    </select>
                  ) : f.type === "toggle" ? (
                    <input
                      type="checkbox"
                      checked={Boolean(v[f.key])}
                      onChange={(e) => change(f.key, e.target.checked)}
                    />
                  ) : f.type === "color" ? (
                    <span className="theme-colour">
                      <input
                        aria-label={f.label}
                        type="color"
                        value={String(v[f.key])}
                        onChange={(e) => change(f.key, e.target.value)}
                      />
                      <output>{String(v[f.key]).toUpperCase()}</output>
                    </span>
                  ) : (
                    <span className="theme-range">
                      <input
                        aria-label={f.label}
                        type="range"
                        min={f.min}
                        max={f.max}
                        step={f.step}
                        value={Number(v[f.key])}
                        onChange={(e) => change(f.key, Number(e.target.value))}
                      />
                      <output>{v[f.key]}</output>
                    </span>
                  )}
                </label>
              ))}
          </fieldset>
        </section>
        <section
          className="theme-editor-preview"
          aria-label="Live theme preview"
        >
          <div
            className="tag-world theme-live-world"
            data-header={v.header}
            data-frame={v.frame}
            data-texture={v.texture}
            data-room-image={v.backgroundImage ? "true" : undefined}
            style={themeStyle(v, data.backgroundRoot)}
          >
            <RoomBackdrop values={v} backgroundRoot={data.backgroundRoot} />
            <header className="tag-world-header">
              <ThemeMotif motif={v.motif} />
              <span className="tag-eyebrow">LIVE PREVIEW · {theme.name}</span>
              <h1>{tag.name}</h1>
              <p>{tag.description || "Your collection, your atmosphere."}</p>
            </header>
            <div
              className="theme-sample-grid"
              style={{
                gap: v.gap,
                gridTemplateColumns: `repeat(auto-fit,minmax(${Math.min(v.cardSize, 180)}px,1fr))`,
              }}
            >
              {(people.length ? people.slice(0, 3) : [null, null, null]).map(
                (p, i) => (
                  <div className="portrait" key={p?.id ?? i}>
                    <div
                      className={`portrait-photo ${p?.thumbnailPath ? "thumbnail-image" : ""}`}
                      style={{ aspectRatio: themeRatio(v) }}
                    >
                      {p?.thumbnailPath ? (
                        <img src={convertFileSrc(p.thumbnailPath)} alt="" />
                      ) : (
                        <span className="initials">
                          {p?.displayName.slice(0, 2) ?? "Aa"}
                        </span>
                      )}
                    </div>
                    <div className="portrait-name">
                      {p?.displayName ?? "Portrait preview"}
                    </div>
                    {v.showSource && (
                      <small className="tag-source">Original column</small>
                    )}
                    {v.showId && <small className="tag-source">ID 001</small>}
                  </div>
                ),
              )}
            </div>
          </div>
        </section>
      </div>
      {mode === "theme" && (
        <fieldset className="theme-save-preset" disabled={busy}>
          <button
            onClick={() =>
              void savePreset(`${tag.name.slice(0, 60)} theme copy`)
            }
          >
            Duplicate theme
          </button>
          <input
            aria-label="New preset name"
            placeholder="Name your reusable preset…"
            maxLength={80}
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
          />
          <button
            disabled={!presetName.trim()}
            onClick={() => void savePreset(presetName.trim())}
          >
            Save as new preset
          </button>
          <small>
            Saved presets are kept even if you cancel this collection’s edits.
          </small>
        </fieldset>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <div className="dialog-footer">
        <button disabled={busy} onClick={onClose}>
          Cancel
        </button>
        <button
          className="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await tagsApi.save(draft);
              await onSaved();
              onClose();
            } catch (e) {
              setError(userMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Saving…" : "Save changes"}
        </button>
      </div>
    </Modal>
  );
}
