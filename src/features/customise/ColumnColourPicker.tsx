import { useId, useLayoutEffect, useRef, useState } from "react";
import { columnPalette } from "./columnPalette";
import { validHex } from "./appearance";
import "./column-colour-picker.css";

export function ColumnColourPicker({
  name,
  value,
  open,
  onOpen,
  onClose,
  onChange,
}: {
  name: string;
  value: string;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onChange: (colour: string) => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el || !open) return;
    setDraft(null);
    setInvalid(false);
    const position = () => {
      const box = trigger.current?.getBoundingClientRect();
      if (!box) return;
      el.style.left = `${Math.max(8, Math.min(box.left, innerWidth - el.offsetWidth - 8))}px`;
      el.style.top = `${Math.max(8, Math.min(box.bottom + 10, innerHeight - el.offsetHeight - 8))}px`;
    };
    el.showPopover();
    position();
    el.querySelector<HTMLButtonElement>(
      "[aria-pressed=true], .column-palette-swatch",
    )?.focus({ preventScroll: true });
    window.addEventListener("resize", position);
    document.addEventListener("scroll", position, true);
    const observer = new ResizeObserver(position);
    observer.observe(el);
    return () => {
      window.removeEventListener("resize", position);
      document.removeEventListener("scroll", position, true);
      observer.disconnect();
    };
  }, [open]);
  const choose = (colour: string) => {
    setDraft(null);
    setInvalid(false);
    onChange(colour.toUpperCase());
  };
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="section-colour-marker"
        aria-label={`Change ${name} column colour`}
        title={`Column colour · ${name}`}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-haspopup="dialog"
        onClick={onOpen}
      >
        <span className="column-colour-label">Column colour</span>
      </button>
      {open && (
        <div
          ref={panel}
          id={id}
          popover="auto"
          role="dialog"
          aria-label={`${name} column colour`}
          className="front-column-colour"
          onToggle={(event) => {
            if (event.newState === "closed") onClose();
          }}
          onContextMenu={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              panel.current?.hidePopover();
              trigger.current?.focus({ preventScroll: true });
            }
          }}
        >
          <div className="front-colour-heading">
            <strong>{name} colour</strong>
            <button
              type="button"
              aria-label="Close colour picker"
              onClick={() => {
                panel.current?.hidePopover();
                trigger.current?.focus({ preventScroll: true });
              }}
            >
              ×
            </button>
          </div>
          <p>Changes appear immediately and save automatically.</p>
          <div
            className="front-colour-swatches"
            role="group"
            aria-label={`${name} pastel colours`}
          >
            {columnPalette.map((colour) => (
              <button
                key={colour.hex}
                type="button"
                className="column-palette-swatch"
                style={{ backgroundColor: colour.hex }}
                aria-label={`${colour.name} ${colour.hex}`}
                title={`${colour.name} · ${colour.hex}`}
                aria-pressed={value.toUpperCase() === colour.hex}
                onClick={() => choose(colour.hex)}
              />
            ))}
          </div>
          <label htmlFor={`${id}-hex`}>Custom colour</label>
          <div className="front-colour-custom">
            <input
              type="color"
              aria-label={`${name} custom colour picker`}
              value={value}
              onInput={(event) => choose(event.currentTarget.value)}
            />
            <input
              id={`${id}-hex`}
              type="text"
              spellCheck={false}
              maxLength={7}
              aria-invalid={invalid}
              aria-describedby={invalid ? `${id}-error` : undefined}
              value={draft ?? value.toUpperCase()}
              onChange={(event) => {
                const next = event.target.value;
                setDraft(next);
                setInvalid(false);
                if (validHex(next)) onChange(next.toUpperCase());
              }}
              onBlur={() => setInvalid(draft !== null && !validHex(draft))}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  if (draft !== null && validHex(draft)) choose(draft);
                  else if (draft !== null) setInvalid(true);
                }
              }}
            />
          </div>
          {invalid && (
            <small id={`${id}-error`} role="alert">
              Use six hexadecimal digits, such as #FAD7CE.
            </small>
          )}
        </div>
      )}
    </>
  );
}
