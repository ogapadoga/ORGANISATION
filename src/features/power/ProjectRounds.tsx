import { useEffect, useState } from "react";
import { Modal } from "../../components/Modal";
import { userMessage } from "../../services/errors";
import { usePowerContext } from "./PowerContext";
import { powerApi } from "./service";
import { compareRounds } from "./rounds";
import type { Project, RoundMember } from "./types";

function RoundView({
  projectId,
  from,
  to,
  roster,
}: {
  projectId: string;
  from: string;
  to: string;
  roster: RoundMember[];
}) {
  const [saved, setSaved] = useState<{
    from: RoundMember[];
    to: RoundMember[];
  } | null>(null);
  const [error, setError] = useState("");
  const [limit, setLimit] = useState(50);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    Promise.all([
      powerApi.roundMembers(projectId, from),
      to && to !== "live"
        ? powerApi.roundMembers(projectId, to)
        : Promise.resolve([]),
    ])
      .then(([a, b]) => {
        if (active) {
          setSaved({ from: a, to: b });
          setError("");
        }
      })
      .catch((e) => {
        if (active) setError(userMessage(e));
      });
    return () => {
      active = false;
    };
  }, [projectId, from, to, attempt]);
  if (error)
    return (
      <p role="alert">
        {error}{" "}
        <button
          onClick={() => {
            setError("");
            retry((n) => n + 1);
          }}
        >
          Retry
        </button>
      </p>
    );
  if (!saved) return <p role="status">Loading round…</p>;
  const changes = to
    ? compareRounds(saved.from, to === "live" ? roster : saved.to)
    : null;
  const count = changes ? changes.length : saved.from.length;
  return (
    <section aria-label={changes ? "Round comparison" : "Saved roster"}>
      <p>
        {changes
          ? count
            ? `${count} changed ${count === 1 ? "portrait" : "portraits"}`
            : "No changes between these rosters."
          : `${count} saved ${count === 1 ? "portrait" : "portraits"}`}
      </p>
      {changes ? (
        changes.slice(0, limit).map((row) => (
          <article key={row.id}>
            <strong>{row.name}</strong>
            <ul>
              {row.details.map((detail, i) => (
                <li
                  key={i}
                  style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
                >
                  {detail}
                </li>
              ))}
            </ul>
          </article>
        ))
      ) : (
        <ol>
          {saved.from.slice(0, limit).map((m) => (
            <li key={m.id}>
              <strong>{m.name}</strong> · {m.rating}/5 · {m.decision}
              {m.notes && (
                <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                  {m.notes}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
      {count > limit && (
        <button onClick={() => setLimit((n) => n + 50)}>Show more</button>
      )}
    </section>
  );
}

export function ProjectRounds({
  project,
  roster,
}: {
  project: Project;
  roster: RoundMember[];
}) {
  const power = usePowerContext()!;
  const rounds = power.data.project_rounds.filter(
    (r) => r.project_id === project.id,
  );
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [draftId, setDraftId] = useState(() => crypto.randomUUID());
  const selected = rounds.find((r) => r.id === from)?.id ?? rounds.at(-1)?.id;
  const target = to === selected ? "" : to;
  return (
    <>
      <button
        onClick={() => {
          setName(`Round ${rounds.length + 1}`);
          setOpen(true);
        }}
      >
        Project rounds
      </button>
      {open && (
        <Modal
          title="Project rounds"
          onClose={() => {
            if (!power.busy) setOpen(false);
          }}
        >
          <p>
            {project.name} · {roster.length} in the current roster
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (power.busy || !name.trim()) return;
              if (
                await power.run({
                  kind: "saveRound",
                  id: draftId,
                  projectId: project.id,
                  name: name.trim(),
                })
              ) {
                setFrom(draftId);
                setTo("");
                setDraftId(crypto.randomUUID());
                setName(`Round ${rounds.length + 2}`);
              }
            }}
          >
            <label>
              Round name
              <input
                required
                maxLength={120}
                value={name}
                disabled={power.busy}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <button disabled={power.busy || !name.trim()}>
              Save current roster as round
            </button>
          </form>
          {power.error && <p role="alert">{power.error}</p>}
          {selected && (
            <>
              <label>
                Saved round
                <select
                  aria-label="Saved round"
                  value={selected}
                  onChange={(e) => setFrom(e.target.value)}
                >
                  {rounds.map((r, i) => (
                    <option key={r.id} value={r.id}>
                      {i + 1}. {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Compare with
                <select
                  aria-label="Compare with"
                  value={target}
                  onChange={(e) => setTo(e.target.value)}
                >
                  <option value="">View saved roster</option>
                  <option value="live">Current roster</option>
                  {rounds.map(
                    (r, i) =>
                      r.id !== selected && (
                        <option key={r.id} value={r.id}>
                          {i + 1}. {r.name}
                        </option>
                      ),
                  )}
                </select>
              </label>
              <RoundView
                key={selected + "/" + target}
                projectId={project.id}
                from={selected}
                to={target}
                roster={roster}
              />
            </>
          )}
        </Modal>
      )}
    </>
  );
}
