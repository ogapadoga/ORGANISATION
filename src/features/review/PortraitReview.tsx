import { userMessage } from "../../services/errors";
import { ReviewImage } from "./ReviewImage";
import { ReviewControls } from "../power/ReviewControls";
import { useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import type { Portrait } from "../../types/domain";
import type { Tag } from "../tags/types";
import { Modal } from "../../components/Modal";
import { reviewSource } from "./service";
import "./review.css";

export function PortraitReview({
  people,
  initialId,
  projectId,
  tags,
  fullscreen,
  onFullscreen,
  onClose,
}: {
  people: Portrait[];
  initialId: string;
  projectId?: string;
  tags: Tag[];
  fullscreen: boolean;
  onFullscreen: (enabled: boolean) => Promise<void>;
  onClose: () => Promise<void>;
}) {
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      people.findIndex((p) => p.id === initialId),
    ),
  );
  const currentIndex = Math.min(index, Math.max(0, people.length - 1)),
    person = people[currentIndex];
  const [details, setDetails] = useState(true),
    [retry, setRetry] = useState(0);
  const [photo, setPhoto] = useState<{
    id: string;
    path: string | null;
    error: string | null;
  } | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [working, setWorking] = useState(false),
    [message, setMessage] = useState("");
  const pending = useRef(false);
  const [cinema, setCinema] = useState(false);
  const previousFullscreen = useRef(false);
  const toggleCinema = async () => {
    if (cinema) {
      await onFullscreen(previousFullscreen.current);
      setCinema(false);
    } else {
      previousFullscreen.current = fullscreen;
      await onFullscreen(true);
      setCinema(true);
    }
  };
  useEffect(() => {
    if (!person) return;
    let active = true;
    reviewSource(person.id)
      .then((path) => {
        if (active) {
          setFailed([]);
          setPhoto({ id: person.id, path, error: null });
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setFailed([]);
          setPhoto({
            id: person.id,
            path: person.thumbnailPath,
            error: userMessage(error),
          });
        }
      });
    return () => {
      active = false;
    };
  }, [person?.id, person?.thumbnailPath, retry]);
  const ready = photo?.id === person?.id;
  const original = ready ? photo?.path : null;
  const path =
    original && !failed.includes(original)
      ? original
      : person?.thumbnailPath && !failed.includes(person.thumbnailPath)
        ? person.thumbnailPath
        : null;
  const kind =
    path && path !== person?.thumbnailPath
      ? "Original photo"
      : "Thumbnail preview, low resolution";
  const run = async (action: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    setWorking(true);
    setMessage("");
    try {
      await action();
    } catch (error) {
      setMessage(userMessage(error));
    } finally {
      pending.current = false;
      setWorking(false);
    }
  };
  return (
    <Modal
      title="Portrait review"
      className={`portrait-review${cinema ? " review-cinema" : ""}`}
      onKeyDown={(event) => {
        if (working) return;
        if (cinema && (event.key === "Escape" || event.key === "F11")) {
          event.preventDefault();
          event.stopPropagation();
          void run(toggleCinema);
          return;
        }
        if (event.key === "F11") {
          event.preventDefault();
          event.stopPropagation();
          void run(() => onFullscreen(!fullscreen));
          return;
        }
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
          return;
        event.preventDefault();
        event.stopPropagation();
        setIndex(
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? Math.max(0, people.length - 1)
              : Math.max(
                  0,
                  Math.min(
                    people.length - 1,
                    currentIndex + (event.key === "ArrowRight" ? 1 : -1),
                  ),
                ),
        );
      }}
      onClose={() => {
        void run(cinema ? toggleCinema : onClose);
      }}
    >
      <div className="review-layout">
        {cinema && (
          <button
            className="review-cinema-exit"
            onClick={() => void run(toggleCinema)}
            disabled={working}
          >
            Exit fullscreen · Esc
          </button>
        )}
        <div className="review-toolbar">
          <button
            type="button"
            disabled={working || currentIndex === 0}
            onClick={() => setIndex(currentIndex - 1)}
            aria-label="Previous portrait"
          >
            Prev
          </button>
          <span aria-live="polite">
            {people.length ? currentIndex + 1 : 0} / {people.length}
          </span>
          <button
            type="button"
            disabled={working || currentIndex >= people.length - 1}
            onClick={() => setIndex(currentIndex + 1)}
            aria-label="Next portrait"
          >
            Next
          </button>
          {person && (
            <ReviewControls
              portraitId={person.id}
              projectId={projectId}
              keyboard
              tags={tags}
              onAdvance={() =>
                setIndex(Math.min(people.length - 1, currentIndex + 1))
              }
            />
          )}
          <button
            type="button"
            aria-pressed={details}
            onClick={() => setDetails((v) => !v)}
          >
            Show details
          </button>
          <button
            type="button"
            disabled={working}
            onClick={() => {
              void run(() => onFullscreen(!fullscreen));
            }}
          >
            {fullscreen ? "Leave fullscreen" : "Fullscreen"}
          </button>
          <button
            type="button"
            title="Left / Right browse; Home / End; 0-5 rate; P pick; R reject; U undecided; Double-click photo for black fullscreen; Escape close"
            aria-label="Review keyboard shortcuts"
          >
            Shortcuts
          </button>
        </div>
        <div
          className="review-stage"
          aria-label="Review photo"
          aria-busy={!ready}
          onDoubleClick={() => {
            if (ready && path) void run(toggleCinema);
          }}
        >
          {!person ? (
            <p>No portraits in this view.</p>
          ) : !ready ? (
            <p role="status">Loading photo…</p>
          ) : path ? (
            <ReviewImage
              key={path}
              src={convertFileSrc(path)}
              alt={`Portrait of ${person.displayName}`}
              onError={() =>
                setFailed((values) =>
                  values.includes(path) ? values : [...values, path],
                )
              }
            />
          ) : (
            <div role="img" aria-label={`No photo for ${person.displayName}`}>
              <span>
                {person.displayName
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((word) => word[0])
                  .join("")}
              </span>
              <p>No photo available</p>
            </div>
          )}
        </div>
        {details && person && (
          <section className="review-details" aria-label="Portrait details">
            <h3>{person.displayName}</h3>
            <div>
              {person.tagIds
                ?.map((id) => tags.find((tag) => tag.id === id))
                .filter((tag) => !!tag)
                .map((tag) => (
                  <span key={tag.id}>{tag.name}</span>
                ))}
            </div>
          </section>
        )}
        <footer className="review-footer">
          <span>{ready && path ? kind : "No photo"}</span>
          {photo?.error && (
            <span>Original unavailable; using the saved preview.</span>
          )}
          {ready && !path && (
            <button type="button" onClick={() => setRetry((v) => v + 1)}>
              Retry photo
            </button>
          )}
        </footer>
        {message && (
          <p role="alert" className="review-error">
            {message}
          </p>
        )}
      </div>
    </Modal>
  );
}
