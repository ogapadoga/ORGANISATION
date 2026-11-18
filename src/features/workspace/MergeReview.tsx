import { useContext, useState } from "react";
import type { Portrait } from "../../types/domain";
import { usePowerContext } from "../power/PowerContext";
import { WorkspaceContext } from "./WorkspaceContext";
import { ConfirmAction, Picture } from "./common";
import type { MergeCandidate, MergeChoices } from "./types";

export function MergeReview({
  ids,
  people,
  onClose,
}: {
  ids: string[];
  people: Map<string, Portrait>;
  onClose: () => void;
}) {
  const ws = useContext(WorkspaceContext)!,
    power = usePowerContext();
  const [choices, set] = useState<MergeChoices>(() => {
    const expected: Record<string, MergeCandidate> = {};
    for (const id of ids) {
      const p = people.get(id)!;
      expected[id] = {
        name: p.displayName,
        notes: p.notes,
        cover: p.thumbnailPath,
        folder: p.linkedFolderPath,
        fields: { ...ws.data.values[id] },
        links: Object.fromEntries(
          (power?.data.portrait_links ?? [])
            .filter((l) => l.portrait_id === id)
            .map((l) => [l.id, [l.label, l.path]]),
        ),
      };
    }
    const fields: Record<string, string> = {};
    for (const id of ids)
      for (const key of Object.keys(expected[id].fields)) fields[key] ??= id;
    return {
      expected,
      fields,
      nameId: ids[0],
      coverId: ids[0],
      defaultFolder: expected[ids[0]].folder,
    };
  });
  const rows = choices.expected,
    order = ids,
    keep = ids[0];
  const label = (id: string) => `${order.indexOf(id) + 1}. ${rows[id].name}`;
  const folders = [
    ...new Set(
      order
        .flatMap((id) => [
          rows[id].folder,
          ...Object.values(rows[id].links).map(([, path]) => path),
        ])
        .filter((p): p is string => !!p),
    ),
  ];
  const options = order.map((id) => (
    <option key={id} value={id}>
      {label(id)}
    </option>
  ));
  return (
    <ConfirmAction
      title="Merge these portraits?"
      deleteProtection
      busy={ws.busy}
      onClose={onClose}
      onConfirm={() =>
        ws.run({
          kind: "merge",
          keepId: keep,
          otherIds: order.slice(1),
          choices,
        })
      }
    >
      <div className="tools-mini-grid tools-merge-candidates">
        {order.map((id) => (
          <div key={id}>
            <Picture path={rows[id].cover} name={rows[id].name} />
            <strong>{label(id)}</strong>
            {rows[id].folder && (
              <span title={rows[id].folder ?? undefined}>
                {rows[id].folder?.split(/[\\/]/).filter(Boolean).at(-1) ||
                  rows[id].folder}
              </span>
            )}
          </div>
        ))}
      </div>
      <label>
        Name from
        <select
          aria-label="Name from"
          value={choices.nameId}
          onChange={(e) => set({ ...choices, nameId: e.target.value })}
        >
          {options}
        </select>
      </label>
      <label>
        Cover from
        <select
          aria-label="Cover from"
          value={choices.coverId}
          onChange={(e) => set({ ...choices, coverId: e.target.value })}
        >
          {options}
        </select>
      </label>
      {folders.length > 0 && (
        <label>
          Default folder
          <select
            aria-label="Default folder"
            value={choices.defaultFolder ?? ""}
            onChange={(e) =>
              set({ ...choices, defaultFolder: e.target.value || null })
            }
          >
            <option value="">No default folder</option>
            {folders.map((path) => (
              <option key={path}>{path}</option>
            ))}
          </select>
        </label>
      )}
      {ws.data.fields.map((f) => {
        const sources = order.filter((id) => f.id in rows[id].fields);
        if (new Set(sources.map((id) => rows[id].fields[f.id])).size < 2)
          return null;
        return (
          <label key={f.id}>
            {f.name}
            <select
              aria-label={f.name}
              value={choices.fields[f.id]}
              onChange={(e) =>
                set({
                  ...choices,
                  fields: { ...choices.fields, [f.id]: e.target.value },
                })
              }
            >
              {sources.map((id) => (
                <option key={id} value={id}>
                  {rows[id].fields[f.id]} · {label(id)}
                </option>
              ))}
            </select>
          </label>
        );
      })}
      <section aria-label="Merge preview">
        <h3>Merged portrait preview</h3>
        <div className="tools-mini-grid">
          <div>
            <Picture
              path={rows[choices.coverId].cover}
              name={rows[choices.nameId].name}
            />
            <strong>{rows[choices.nameId].name}</strong>
          </div>
        </div>
        {folders.map((path) => (
          <p key={path}>
            {path === choices.defaultFolder
              ? "Default folder"
              : "Additional folder"}{" "}
            · {path}
          </p>
        ))}
        {ws.data.fields
          .filter((f) => choices.fields[f.id])
          .map((f) => (
            <p key={f.id}>
              {f.name} · {rows[choices.fields[f.id]].fields[f.id]}
            </p>
          ))}
      </section>
      <p>
        The kept record stays in its column. Collections and notes are combined.
        The other {order.length === 2 ? "portrait moves" : "portraits move"} to
        Recently Deleted for 30 days. Undo restores the group.
      </p>
    </ConfirmAction>
  );
}
