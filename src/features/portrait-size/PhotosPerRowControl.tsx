import { useState } from "react";
import {
  MAX_PHOTO_COLUMNS,
  MIN_PHOTO_COLUMNS,
  photoColumnCount,
} from "../../state/columnPreferences";

export function PhotosPerRowControl({
  name,
  value,
  resolved,
  onChange,
}: {
  name: string;
  value: number | null;
  resolved: number;
  onChange: (value: number | null) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const invalid =
    draft !== null && draft !== "" && photoColumnCount(Number(draft)) === null;
  return (
    <div
      className="photos-per-row-control"
      onContextMenu={(event) => event.stopPropagation()}
    >
      <label>
        <span>Photos per row</span>
        <input
          type="number"
          min={MIN_PHOTO_COLUMNS}
          max={MAX_PHOTO_COLUMNS}
          step={1}
          aria-label={`Photos per row for ${name}`}
          aria-invalid={invalid || undefined}
          title={`Choose ${MIN_PHOTO_COLUMNS}–${MAX_PHOTO_COLUMNS} photos per row`}
          value={draft ?? (value === null ? "" : String(value))}
          placeholder={String(resolved)}
          onChange={(event) => {
            const text = event.currentTarget.value;
            setDraft(text);
            const next = text === "" ? null : photoColumnCount(Number(text));
            if (next !== null) onChange(next);
          }}
          onBlur={() => setDraft(null)}
          onWheel={(event) => event.currentTarget.blur()}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              event.currentTarget.blur();
            }
          }}
        />
      </label>
      <button
        type="button"
        aria-label={`Use automatic photos per row for ${name}`}
        aria-pressed={value === null}
        title="Let the category width determine the number of photos per row"
        onClick={() => {
          setDraft(null);
          onChange(null);
        }}
      >
        Auto
      </button>
    </div>
  );
}
