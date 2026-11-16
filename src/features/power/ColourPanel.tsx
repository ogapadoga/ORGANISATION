import { userMessage } from "../../services/errors";
import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import type { Portrait } from "../../types/domain";
import { importPhoto, releasePhoto } from "../thumbnail/service";
import { usePowerContext } from "./PowerContext";
import { powerApi } from "./service";
import { colourDistance } from "./rules";
import { PowerRoster } from "./PowerRoster";
import { invoke } from "@tauri-apps/api/core";
export function ColourPanel({
  onProfile,
  onReview,
  tags,
}: {
  tags: import("../tags/types").Tag[];
  onProfile: (id: string) => void;
  onReview: (people: Portrait[]) => void;
}) {
  const power = usePowerContext()!,
    [colour, setColour] = useState("#C89A87"),
    [threshold, setThreshold] = useState(120),
    [query, setQuery] = useState(""),
    [tag, setTag] = useState(""),
    [minRating, setMinRating] = useState(0),
    [running, setRunning] = useState(false),
    [message, setMessage] = useState("");
  const stop = useRef(false);
  useEffect(
    () => () => {
      stop.current = true;
    },
    [],
  );
  const index = new Map(
      power.data.image_colours.map((c) => [c.portrait_id, c]),
    ),
    reviews = new Map(
      power.data.portrait_reviews.map((r) => [r.portrait_id, r]),
    );
  const pending = power.people.filter(
    (p) =>
      p.thumbnailPath && index.get(p.id)?.thumbnail_path !== p.thumbnailPath,
  );
  const shown = power.people
    .map((p) => ({ p, c: index.get(p.id) }))
    .filter(
      ({ p, c }) =>
        c?.thumbnail_path === p.thumbnailPath &&
        (!tag || !!p.tagIds?.includes(tag)) &&
        colourDistance(c.colour, colour) <= threshold &&
        p.displayName.toLowerCase().includes(query.toLowerCase()) &&
        (reviews.get(p.id)?.rating ?? 0) >= minRating,
    )
    .sort(
      (a, b) =>
        colourDistance(a.c!.colour, colour) -
        colourDistance(b.c!.colour, colour),
    )
    .map((v) => v.p);
  async function build() {
    stop.current = false;
    setRunning(true);
    let count = 0,
      skipped = 0;
    try {
      for (let i = 0; i < pending.length && !stop.current; i += 25) {
        const result = await power.task(
          () => powerApi.colours(pending.slice(i, i + 25).map((p) => p.id)),
          false,
        );
        count += result.filter((r) => r.colour).length;
        skipped += result.filter((r) => r.error).length;
        setMessage(`${count} indexed · ${skipped} skipped`);
      }
    } catch (e) {
      setMessage(userMessage(e));
    } finally {
      setRunning(false);
    }
  }
  async function reference() {
    let token: string | null = null;
    try {
      const path = await open({
        multiple: false,
        filters: [
          { name: "Reference image", extensions: ["jpg", "jpeg", "png"] },
        ],
      });
      if (typeof path !== "string") return;
      const image = await importPhoto({ kind: "file", path });
      if (!image) return;
      token = image.token;
      setColour(await invoke<string>("power_reference_colour", { token }));
    } catch (e) {
      setMessage(userMessage(e));
    } finally {
      if (token) await releasePhoto(token);
    }
  }
  return (
    <section className="power-panel">
      <h2>Visual colour search</h2>
      <p>
        Find photos by their dominant colour, without face recognition or online
        services. Results rank by RGB colour distance; this searches the saved
        thumbnail appearance.
      </p>
      <div className="power-row">
        <label>
          Target colour
          <input
            type="color"
            aria-label="Target colour"
            value={colour}
            onChange={(e) => setColour(e.target.value)}
          />
        </label>
        <button
          disabled={power.busy || running}
          onClick={() => void reference()}
        >
          Use reference photo…
        </button>
        <label>
          Tolerance
          <input
            type="range"
            min={10}
            max={442}
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
          />
          {threshold}
        </label>
        <input
          aria-label="Search colour results"
          placeholder="Filter names…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <label>
          Collection
          <select
            aria-label="Colour result collection"
            value={tag}
            onChange={(e) => setTag(e.target.value)}
          >
            <option value="">Any collection</option>
            {tags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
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
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <button
          disabled={power.busy || running || !pending.length}
          onClick={() => void build()}
        >
          Index {pending.length} new / changed photos
        </button>
        {running && (
          <button
            onClick={() => {
              stop.current = true;
            }}
          >
            Stop after this batch
          </button>
        )}
      </div>
      <p role="status">
        {message || `${power.data.image_colours.length} portraits indexed`}
      </p>
      <PowerRoster
        people={shown}
        onProfile={onProfile}
        onReview={() => onReview(shown)}
      />
    </section>
  );
}
