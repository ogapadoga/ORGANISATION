import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { usePowerContext } from "./PowerContext";
import type { Decision } from "./types";
import "./power.css";
export function ReviewControls({
  portraitId,
  projectId = null,
  onAdvance,
  keyboard = false,
  tags = [],
}: {
  portraitId: string;
  projectId?: string | null;
  onAdvance?: () => void;
  keyboard?: boolean;
  tags?: { id: string; name: string }[];
}) {
  const power = usePowerContext(),
    [advance, setAdvance] = useState(false),
    [tag, setTag] = useState("");
  const current = useRef({ portraitId, projectId });
  current.current = { portraitId, projectId };
  const review = projectId
    ? power?.data.project_people.find(
        (r) => r.project_id === projectId && r.portrait_id === portraitId,
      )
    : power?.data.portrait_reviews.find((r) => r.portrait_id === portraitId);
  const change = useRef<(rating: number, decision: Decision) => void>(
    () => undefined,
  );
  change.current = (rating, decision) => {
    if (!power || power.busy) return;
    const target = { ...current.current };
    void power
      .run({
        kind: "review",
        ...target,
        rating,
        decision,
        notes: projectId
          ? (power.data.project_people.find(
              (r) => r.portrait_id === portraitId && r.project_id === projectId,
            )?.notes ?? "")
          : "",
      })
      .then((saved) => {
        if (
          saved &&
          advance &&
          target.portraitId === current.current.portraitId
        )
          onAdvance?.();
      });
  };
  useEffect(() => {
    if (!keyboard) return;
    const key = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.repeat ||
        (event.target instanceof Element &&
          event.target.closest(
            "input:not([type=checkbox]):not([type=radio]),textarea,select,[contenteditable=true]",
          ))
      )
        return;
      const rating = /^[0-5]$/.test(event.key) ? Number(event.key) : null;
      const decision = (
        { p: "pick", r: "reject", u: "undecided" } as Record<
          string,
          Decision | undefined
        >
      )[event.key.toLowerCase()];
      if (rating === null && !decision) return;
      event.preventDefault();
      event.stopPropagation();
      change.current(
        rating ?? review?.rating ?? 0,
        decision ?? review?.decision ?? "undecided",
      );
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [keyboard, review?.rating, review?.decision]);
  if (!power) return null;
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
            change.current(
              Number(e.target.value),
              review?.decision ?? "undecided",
            )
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
            onClick={() => change.current(review?.rating ?? 0, decision)}
          >
            {decision[0].toUpperCase() + decision.slice(1)}
          </button>
        ))}
      </div>
      {keyboard && (
        <>
          <label>
            <input
              type="checkbox"
              checked={advance}
              onChange={(e) => setAdvance(e.target.checked)}
            />
            Auto-advance
          </label>
        </>
      )}
      {tags.length > 0 && (
        <>
          <select
            aria-label="Quick review collection"
            value={tag}
            onChange={(e) => setTag(e.target.value)}
          >
            <option value="">Choose collection…</option>
            {tags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <button
            disabled={!tag || power.busy}
            onClick={() => {
              void power
                .task(() =>
                  invoke("assign_tags", {
                    portraitIds: [portraitId],
                    tagIds: [tag],
                    mode: "add",
                  }),
                )
                .catch(() => {
                  /* power.task exposes the failure through the shared Power error state. */
                });
            }}
          >
            Add collection
          </button>
        </>
      )}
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
