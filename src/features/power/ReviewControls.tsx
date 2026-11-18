import { usePowerContext } from "./PowerContext";
import type { Decision } from "./types";
import "./power.css";
export function RatingFields({
  rating,
  decision,
  disabled,
  change,
}: {
  rating: number;
  decision: Decision;
  disabled: boolean;
  change: (rating: number, decision: Decision) => void;
}) {
  return (
    <div
      className="power-review-controls"
      aria-label="Portrait rating and decision"
    >
      <label>
        <span className="review-rating-label">Rating</span>
        <select
          aria-label="Portrait rating"
          disabled={disabled}
          value={rating}
          onChange={(e) => change(Number(e.target.value), decision)}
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
        {(["pick", "reject", "undecided"] as const).map((choice) => (
          <button
            key={choice}
            type="button"
            disabled={disabled}
            aria-pressed={decision === choice}
            onClick={() => change(rating, choice)}
          >
            {choice[0].toUpperCase() + choice.slice(1)}
          </button>
        ))}
      </div>
    </div>
  );
}
export function ReviewControls({ portraitId }: { portraitId: string }) {
  const power = usePowerContext();
  if (!power) return null;
  const review = power.data.portrait_reviews.find(
    (r) => r.portrait_id === portraitId,
  );
  return (
    <>
      <RatingFields
        rating={review?.rating ?? 0}
        decision={review?.decision ?? "undecided"}
        disabled={power.busy}
        change={(rating, decision) =>
          void power.run({
            kind: "review",
            portraitId,
            projectId: null,
            rating,
            decision,
            notes: "",
          })
        }
      />
      {power.error && <span role="alert">{power.error}</span>}
    </>
  );
}
