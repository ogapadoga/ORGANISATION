import { useContext, useEffect, useRef, useState } from "react";
import { WorkspaceContext } from "./WorkspaceContext";
export function ProfileFields({ id }: { id: string }) {
  const workspace = useContext(WorkspaceContext);
  const saved = workspace?.data.values[id];
  const editRevision = useRef(0);
  const [draft, setDraft] = useState<Record<string, string>>(saved ?? {}),
    [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) setDraft(saved ?? {});
  }, [saved, dirty]);
  if (!workspace) return null;
  const { data, busy, run } = workspace;
  const shortlisted = data.shortlist.includes(id);
  return (
    <section
      className="profile-custom-fields"
      aria-label="Profile details and shortlist"
    >
      <button
        disabled={busy}
        aria-pressed={shortlisted}
        onClick={() =>
          void run({
            kind: "shortlist",
            ids: shortlisted
              ? data.shortlist.filter((p) => p !== id)
              : [...data.shortlist, id],
          })
        }
      >
        {shortlisted ? "Remove from shortlist" : "Add to shortlist"}
      </button>
      {!!data.fields.length && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const submittedRevision = editRevision.current;
            void run({
              kind: "saveFields",
              portraitId: id,
              values: draft,
            }).then((ok) => {
              if (ok && submittedRevision === editRevision.current)
                setDirty(false);
            });
          }}
        >
          <h4>Profile details</h4>
          {data.fields.map((field) => (
            <label key={field.id}>
              {field.name}
              <input
                type={field.kind === "text" ? "text" : field.kind}
                step={field.kind === "number" ? "any" : undefined}
                maxLength={2000}
                value={draft[field.id] ?? ""}
                onChange={(e) => {
                  ++editRevision.current;
                  setDirty(true);
                  setDraft((v) => ({ ...v, [field.id]: e.target.value }));
                }}
              />
            </label>
          ))}
          <button disabled={busy || !dirty} type="submit">
            Save profile details
          </button>
        </form>
      )}
    </section>
  );
}
