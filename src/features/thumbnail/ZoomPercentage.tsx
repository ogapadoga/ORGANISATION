import { useState } from "react";
export function ZoomPercentage({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  function finish() {
    const parsed = Number(editing);
    if (editing?.trim() && Number.isFinite(parsed))
      onChange(Math.max(100, Math.min(800, parsed)));
    setEditing(null);
  }
  return (
    <input
      aria-label="Zoom percentage"
      type="number"
      min="100"
      max="800"
      value={editing ?? value}
      onFocus={() => setEditing(String(value))}
      onChange={(e) => {
        setEditing(e.target.value);
        const n = e.target.valueAsNumber;
        if (n >= 100 && n <= 800) onChange(n);
      }}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          finish();
          e.currentTarget.blur();
        }
      }}
    />
  );
}
