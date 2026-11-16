import { EmptyState } from "../../components/EmptyState";
import { useState } from "react";
import type { Portrait } from "../../types/domain";
import { usePowerContext } from "./PowerContext";
import { ConfirmButton } from "./ProfileExtras";
import { MembershipPicker, PowerRoster } from "./PowerRoster";
import { ReviewControls } from "./ReviewControls";
export function ProjectsPanel({
  onProfile,
  onReview,
  initialId,
}: {
  initialId?: string;
  onProfile: (id: string) => void;
  onReview: (people: Portrait[], projectId?: string) => void;
}) {
  const power = usePowerContext()!;
  const [active, setActive] = useState<string | null>(initialId ?? null),
    [adding, setAdding] = useState(false),
    [name, setName] = useState(""),
    [editing, setEditing] = useState(false),
    [decision, setDecision] = useState("any"),
    [minRating, setMinRating] = useState(0),
    [query, setQuery] = useState("");
  const project = power.data.projects.find((p) => p.id === active),
    members = power.data.project_people
      .filter((p) => p.project_id === active)
      .sort((a, b) => a.position - b.position),
    byId = new Map(power.people.map((p) => [p.id, p]));
  const shown = members
    .filter(
      (m) =>
        (decision === "any" || m.decision === decision) &&
        m.rating >= minRating,
    )
    .map((m) => byId.get(m.portrait_id))
    .filter(
      (p): p is Portrait =>
        !!p && p.displayName.toLowerCase().includes(query.toLowerCase()),
    );
  const move = (id: string, direction: number) => {
    const ids = members.map((m) => m.portrait_id),
      index = ids.indexOf(id),
      target = Math.max(0, Math.min(ids.length - 1, index + direction));
    [ids[index], ids[target]] = [ids[target], ids[index]];
    void power.run({ kind: "members", projectId: active!, ids });
  };
  return (
    <section className="power-panel">
      <h2>Project workspaces</h2>
      <p>
        Each project keeps its own ordered selection, ratings, decisions and
        notes. Portrait photos and names remain shared.
      </p>
      {!power.data.projects.length && !adding ? (
        <EmptyState
          icon="studio"
          title="Start a project"
          description="Bring portraits together for a job, with its own ratings and notes."
          action={
            <button onClick={() => setAdding(true)}>+ New project</button>
          }
        />
      ) : (
        <>
          <div className="power-row">
            <select
              aria-label="Current project"
              value={active ?? ""}
              onChange={(e) => setActive(e.target.value || null)}
            >
              <option value="">Choose a project…</option>
              {power.data.projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button onClick={() => setAdding((v) => !v)}>+ New project</button>
          </div>
        </>
      )}
      {adding && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void power
              .run({ kind: "project", id: null, name, notes: "" })
              .then((ok) => {
                if (ok) {
                  setAdding(false);
                  setName("");
                }
              });
          }}
        >
          <label>
            Project name
            <input
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <button disabled={power.busy}>Create project</button>
        </form>
      )}
      {project && (
        <>
          <form
            key={project.id}
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              void power.run({
                kind: "project",
                id: project.id,
                name: String(form.get("name")),
                notes: String(form.get("notes")),
              });
            }}
          >
            <label>
              Name
              <input
                name="name"
                required
                maxLength={120}
                defaultValue={project.name}
              />
            </label>
            <label>
              Project notes
              <textarea
                name="notes"
                maxLength={20000}
                defaultValue={project.notes}
              />
            </label>
            <div className="power-row">
              <button disabled={power.busy}>Save project details</button>
              <button type="button" onClick={() => setEditing(true)}>
                Choose portraits
              </button>
              <ConfirmButton
                deleteProtection
                disabled={power.busy}
                onConfirm={() =>
                  void power.run({ kind: "deleteProject", id: project.id })
                }
              >
                Delete project
              </ConfirmButton>
            </div>
          </form>
          {editing && (
            <MembershipPicker
              people={power.people}
              initial={members.map((m) => m.portrait_id)}
              onClose={() => setEditing(false)}
              busy={power.busy}
              onSave={(ids) =>
                power.run({ kind: "members", projectId: project.id, ids })
              }
            />
          )}
          <div className="power-row">
            <input
              aria-label="Search project portraits"
              placeholder="Search project names…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <label>
              Decision
              <select
                value={decision}
                onChange={(e) => setDecision(e.target.value)}
              >
                {["any", "pick", "reject", "undecided"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Minimum rating
              <select
                value={minRating}
                onChange={(e) => setMinRating(Number(e.target.value))}
              >
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <PowerRoster
            people={shown}
            onProfile={onProfile}
            onReview={() => onReview(shown, project.id)}
            onMove={move}
          />
          <details>
            <summary>Edit project decisions and notes</summary>
            <div className="power-list">
              {members.slice(0, 100).map((member) => (
                <article key={member.portrait_id}>
                  <strong>{byId.get(member.portrait_id)?.displayName}</strong>
                  <ReviewControls
                    portraitId={member.portrait_id}
                    projectId={project.id}
                  />
                  <textarea
                    aria-label={`Project note ${byId.get(member.portrait_id)?.displayName}`}
                    key={member.portrait_id + member.notes}
                    maxLength={20000}
                    defaultValue={member.notes}
                    onBlur={(e) => {
                      if (e.target.value !== member.notes)
                        void power.run({
                          kind: "review",
                          portraitId: member.portrait_id,
                          projectId: project.id,
                          rating: member.rating,
                          decision: member.decision,
                          notes: e.target.value,
                        });
                    }}
                  />
                </article>
              ))}
            </div>
            <p className="power-hint">
              For larger projects, review portraits to rate or decide on the
              complete selection.
            </p>
          </details>
        </>
      )}
    </section>
  );
}
