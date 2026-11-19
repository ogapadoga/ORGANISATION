import { useRef, useState, useEffect } from "react";
import { portraitFont, readPortraitFont } from "./portraitFont";
import { userMessage } from "../../services/errors";

export function PortraitFontControl({
  value,
  onChange,
}: {
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const active = useRef(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const saved = portraitFont(value);
  return (
    <div className="portrait-font-control">
      <h3>Portrait names</h3>
      <p>{saved?.name ?? "Woodford Bourne PRO Bold Italic"}</p>
      <input
        ref={input}
        type="file"
        accept=".ttf,.otf"
        aria-label="Upload portrait name font"
        hidden
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          setBusy(true);
          setError("");
          try {
            const font = await readPortraitFont(file);
            if (active.current) onChange(font);
          } catch (error) {
            if (active.current)
              setError(userMessage(error, "Unable to load this font."));
          } finally {
            if (active.current) setBusy(false);
          }
        }}
      />
      <div className="button-row">
        <button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          {busy ? "Loading font…" : "Upload font…"}
        </button>
        {saved && (
          <button type="button" disabled={busy} onClick={() => onChange(null)}>
            Use default font
          </button>
        )}
      </div>
      <p>
        TTF or OTF, up to 5 MB. Uploading replaces the current portrait font.
        Included in catalogue backups.
      </p>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
