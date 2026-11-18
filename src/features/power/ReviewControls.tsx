import { usePowerContext } from "./PowerContext";
import type { Decision } from "./types";
import "./power.css";
export function ReviewControls({
  portraitId,
  projectId = null,
}: {
  portraitId: string;
  projectId?: string | null;
}) {
  const power = usePowerContext();
  const review = projectId
    ? power?.data.project_people.find(
        (r) => r.project_id === projectId && r.portrait_id === portraitId,
      )
    : power?.data.portrait_reviews.find((r) => r.portrait_id === portraitId);
  if (!power) return null;
  function change(rating: number, decision: Decision) {
    if (!power || power.busy) return;
    void power.run({
      kind: "review",
      portraitId,
      projectId,
      rating,
      decision,
      notes: projectId
        ? (power.data.project_people.find(
            (r) => r.portrait_id === portraitId && r.project_id === projectId,
          )?.notes ?? "")
        : "",
    });
  }
  return (
    <div
      className="power-review-controls"
      aria-label="Portrait rating and decision"
    >
      {projectId && (
        <span className="review-project-name">
          Project:{" "}
          {power.data.projects.find((p) => p.id === projectId)?.name ??
            "Project"}
        </span>
      )}
      <label>
        <span className="review-rating-label">Rating</span>
        <select
          aria-label="Portrait rating"
          disabled={power.busy}
          value={review?.rating ?? 0}
          onChange={(e) =>
            change(Number(e.target.value), review?.decision ?? "undecided")
          }
        >
          {[0, 1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={n}>
              {n ? `${n} / 5` : "Unrated"}
            </option>
          ))}
        </select>
      </label>
      <div
        className="rating-segments"
        role="group"
        aria-label="Rating decision"
      >
        {(["pick", "reject", "undecided"] as const).map((decision) => (
          <button
            key={decision}
            type="button"
            disabled={power.busy}
            aria-pressed={(review?.decision ?? "undecided") === decision}
            onClick={() => change(review?.rating ?? 0, decision)}
          >
            {decision[0].toUpperCase() + decision.slice(1)}
          </button>
        ))}
      </div>
      {projectId && (
        <textarea
          aria-label="Project review note"
          key={
            portraitId +
            projectId +
            (power.data.project_people.find(
              (m) => m.project_id === projectId && m.portrait_id === portraitId,
            )?.notes ?? "")
          }
          defaultValue={
            power.data.project_people.find(
              (m) => m.project_id === projectId && m.portrait_id === portraitId,
            )?.notes ?? ""
          }
          placeholder="Notes for this project…"
          maxLength={20000}
          onBlur={(e) => {
            const notes =
              power.data.project_people.find(
                (m) =>
                  m.project_id === projectId && m.portrait_id === portraitId,
              )?.notes ?? "";
            if (e.target.value !== notes)
              void power.run({
                kind: "review",
                portraitId,
                projectId,
                rating: review?.rating ?? 0,
                decision: review?.decision ?? "undecided",
                notes: e.target.value,
              });
          }}
        />
      )}
      {power.error && <span role="alert">{power.error}</span>}
    </div>
  );
}
