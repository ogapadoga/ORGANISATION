import { useId, useState, type CSSProperties } from "react";
import type { Section } from "../../types/domain";
import { Icon } from "../../components/Icon";
import { appearance, bodyFonts, headingFonts, validHex } from "./appearance";
import { columnPalette } from "./columnPalette";
import "./customise.css";
import { interfaceTheme } from "./uiTheme";

function ColourControl({
  label,
  value,
  disabled,
  onChange,
  palette = false,
}: {
  label: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  palette?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const id = useId();
  const commit = () => {
    if (draft === null) return;
    if (!validHex(draft.trim())) {
      setError(true);
      return;
    }
    onChange(draft.trim().toUpperCase());
    setDraft(null);
    setError(false);
  };
  return (
    <div
      className="customise-colour"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setPaletteOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && paletteOpen) {
          event.stopPropagation();
          setPaletteOpen(false);
        }
      }}
    >
      <label htmlFor={id}>{label}</label>
      <div className="colour-field">
        <input
          type="color"
          aria-label={`${label} picker`}
          value={validHex(value) ? value : "#F5EEDB"}
          disabled={disabled}
          onChange={(e) => {
            setDraft(null);
            setError(false);
            onChange(e.target.value.toUpperCase());
          }}
        />
        <input
          id={id}
          type="text"
          spellCheck={false}
          maxLength={7}
          value={draft ?? value.toUpperCase()}
          disabled={disabled}
          aria-invalid={error}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(false);
          }}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
            if (e.key === "Escape") {
              setDraft(null);
              setError(false);
            }
          }}
        />
        <span aria-hidden="true">⌄</span>
      </div>
      {palette && (
        <>
          <button
            type="button"
            className="column-palette-trigger"
            aria-expanded={paletteOpen}
            aria-controls={`${id}-palette`}
            onClick={() => setPaletteOpen((open) => !open)}
          >
            Choose from 36 pastels <span aria-hidden="true">⌄</span>
          </button>
          {paletteOpen && (
            <div
              id={`${id}-palette`}
              className="column-palette"
              role="group"
              aria-label={`${label} pastel colours`}
            >
              {columnPalette.map((colour) => (
                <button
                  key={colour.hex}
                  type="button"
                  className="column-palette-swatch"
                  style={{ backgroundColor: colour.hex }}
                  aria-label={`${label}: ${colour.name} ${colour.hex}`}
                  aria-pressed={value.toUpperCase() === colour.hex}
                  title={`${colour.name} · ${colour.hex}`}
                  onClick={() => {
                    setDraft(null);
                    setError(false);
                    onChange(colour.hex);
                    setPaletteOpen(false);
                  }}
                />
              ))}
            </div>
          )}
        </>
      )}
      {error && (
        <small id={`${id}-error`} role="alert">
          Enter six hexadecimal digits, for example #FAD7CE.
        </small>
      )}
    </div>
  );
}
function Slider({
  label,
  value,
  max,
  unit,
  disabled,
  onChange,
  onEnd,
}: {
  label: string;
  value: number;
  max: number;
  unit: string;
  disabled?: boolean;
  onChange: (value: number) => void;
  onEnd: () => void;
}) {
  const id = useId();
  return (
    <div className="customise-slider">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="range"
        min={0}
        max={max}
        step={1}
        value={value}
        style={
          { "--range-progress": `${(value / max) * 100}%` } as CSSProperties
        }
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onEnd}
        onPointerCancel={onEnd}
        onKeyUp={onEnd}
        onBlur={onEnd}
      />
      <output htmlFor={id}>
        {value}
        {unit}
      </output>
    </div>
  );
}
export function CustomisePage({
  sections,
  settings,
  boardsName,
  onNavigate,
  onSettings,
  onChange,
  onFlush,
}: {
  sections: Section[];
  settings: Record<string, unknown>;
  boardsName: string;
  onNavigate: (page: "portraits" | "boards" | "tags" | "room") => void;
  onSettings: () => void;
  onChange: (
    values: Record<string, unknown>,
    sections?: Section[],
    debounce?: boolean,
  ) => void;
  onFlush: () => void;
}) {
  const a = appearance(settings);
  return (
    <div className="customise-page">
      <header className="customise-brand">
        <span>ORGANISATION</span>
      </header>
      <div className="customise-layout">
        <nav className="customise-nav" aria-label="Application pages">
          <button onClick={() => onNavigate("room")}>
            <Icon name="grid" size={24} />
            Room
          </button>
          <button onClick={() => onNavigate("portraits")}>
            <Icon name="grid" size={24} />
            Portraits
          </button>
          <button onClick={() => onNavigate("boards")}>
            <Icon name="folder" size={24} />
            {boardsName}
          </button>
          <button aria-current="page">
            <Icon name="sliders" size={24} />
            Customise
          </button>
          <button onClick={() => onNavigate("tags")}>◇ Tags</button>
          <button onClick={onSettings}>
            <Icon name="settings" size={24} />
            Settings
          </button>
        </nav>
        <main className="customise-panel" aria-label="Customise appearance">
          <section aria-labelledby="interface-theme-heading">
            <h2 id="interface-theme-heading">Interface theme</h2>
            <p>
              Choose a minimal light interface or neutral charcoal. Photos and
              saved column colours stay unchanged.
            </p>
            <div
              className="ui-theme-options"
              role="group"
              aria-label="Interface theme"
            >
              {(["light", "dark"] as const).map((theme) => (
                <button
                  type="button"
                  key={theme}
                  aria-pressed={interfaceTheme(settings) === theme}
                  onClick={() =>
                    onChange({ ui_theme: theme, ui_palette: "minimal" })
                  }
                >
                  {theme === "light" ? "Light" : "Dark"}
                </button>
              ))}
            </div>
          </section>
          <section aria-labelledby="colour-heading">
            <h2 id="colour-heading">Column colours</h2>
            <p>
              Choose a colour for each column. These colours appear in your
              category backgrounds.
            </p>
            <div className="customise-colours">
              {sections.map((s) => (
                <ColourControl
                  key={s.id}
                  label={s.name}
                  value={s.color}
                  palette
                  onChange={(color) =>
                    onChange(
                      {},
                      sections.map((x) =>
                        x.id === s.id ? { ...x, color } : x,
                      ),
                      true,
                    )
                  }
                />
              ))}
            </div>
          </section>
          <section aria-labelledby="font-heading">
            <h2 id="font-heading">Fonts</h2>
            <p>Select the font used across titles, labels and UI text.</p>
            <div className="customise-fonts">
              <label>
                Headings
                <select
                  value={a.heading}
                  onChange={(e) =>
                    onChange({
                      appearance_font_pairing: "custom",
                      appearance_heading_font: e.target.value,
                      appearance_body_font: a.body,
                    })
                  }
                >
                  {Object.entries(headingFonts).map(([key, font]) => (
                    <option key={key} value={key}>
                      {font.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Body text
                <select
                  value={a.body}
                  onChange={(e) =>
                    onChange({
                      appearance_font_pairing: "custom",
                      appearance_heading_font: a.heading,
                      appearance_body_font: e.target.value,
                    })
                  }
                >
                  {Object.entries(bodyFonts).map(([key, font]) => (
                    <option key={key} value={key}>
                      {font.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>
          <section aria-labelledby="overlay-heading">
            <div className="customise-section-title">
              <h2 id="overlay-heading">Thumbnail overlay</h2>
              <button
                className="customise-switch"
                type="button"
                role="switch"
                aria-label="Thumbnail overlay"
                aria-checked={a.enabled}
                onClick={() =>
                  onChange({ thumbnail_overlay_enabled: !a.enabled })
                }
              >
                <span />
              </button>
            </div>
            <p>Apply a faint peach-pink overlay to all thumbnails.</p>
            <div className="customise-overlay">
              <ColourControl
                label="Overlay colour"
                value={a.colour}
                disabled={!a.enabled}
                onChange={(value) =>
                  onChange({ thumbnail_overlay_colour: value }, [], true)
                }
              />
              <Slider
                label="Overlay strength"
                value={a.strength}
                max={100}
                unit="%"
                disabled={!a.enabled}
                onChange={(value) =>
                  onChange({ thumbnail_overlay_strength: value }, [], true)
                }
                onEnd={onFlush}
              />
            </div>
          </section>
          <section aria-labelledby="options-heading">
            <h2 id="options-heading">Additional options</h2>
            <p>Fine-tune the visual style.</p>
            <div className="customise-options">
              <Slider
                label="Corner radius"
                value={a.radius}
                max={32}
                unit=" px"
                onChange={(value) =>
                  onChange({ thumbnail_corner_radius: value }, [], true)
                }
                onEnd={onFlush}
              />
              <Slider
                label="Shadow"
                value={a.shadow}
                max={30}
                unit="%"
                onChange={(value) =>
                  onChange({ thumbnail_shadow: value }, [], true)
                }
                onEnd={onFlush}
              />
            </div>
          </section>
        </main>
      </div>
    </div>
  );
}
