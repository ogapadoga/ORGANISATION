import { useState } from "react";
import type { DeskNode } from "./model";
export function Inspector({
  node,
  onSave,
  onCancel,
  onDirty,
  busy,
}: {
  node: DeskNode;
  onSave: (node: DeskNode) => Promise<void>;
  onCancel: () => void;
  onDirty: () => void;
  busy: boolean;
}) {
  const [draft, setDraft] = useState(node);
  const update = (values: Partial<DeskNode>) => {
    setDraft({ ...draft, ...values });
    onDirty();
  };
  return (
    <form
      className="desk-inspector"
      aria-label="Canvas item properties"
      onSubmit={(event) => {
        event.preventDefault();
        void onSave(draft);
      }}
    >
      <h2>
        {node.kind === "portrait" ? "Portrait annotation" : "Item properties"}
      </h2>
      {!node.noteId && (
        <>
          <label>
            Title
            <input
              aria-label="Item title"
              value={draft.title}
              maxLength={200}
              onChange={(e) => update({ title: e.target.value })}
            />
          </label>
          <label>
            Notes
            <textarea
              aria-label="Item notes"
              value={draft.body}
              maxLength={4000}
              onChange={(e) => update({ body: e.target.value })}
            />
          </label>
        </>
      )}
      <label>
        Colour
        <input
          aria-label="Item colour"
          type="color"
          value={draft.color}
          onChange={(e) => update({ color: e.target.value })}
        />
      </label>
      <div className="desk-dimensions">
        {(["x", "y", "w", "h"] as const).map((key) => (
          <label key={key}>
            {{ x: "X", y: "Y", w: "Width", h: "Height" }[key]}
            <input
              aria-label={`Item ${key}`}
              type="number"
              min={key === "w" || key === "h" ? 40 : -20000}
              max={key === "w" || key === "h" ? 2400 : 20000}
              value={draft[key]}
              onChange={(e) => update({ [key]: Number(e.target.value) })}
            />
          </label>
        ))}
      </div>
      <button disabled={busy} type="submit">
        Apply changes
      </button>
      <button disabled={busy} type="button" onClick={onCancel}>
        Cancel editing
      </button>
    </form>
  );
}
