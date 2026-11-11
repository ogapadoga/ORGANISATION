import { SmartRoomDoors } from "../power/RoomsPanel";
import { useMemo, useState } from "react";
import type { TagSnapshot } from "./types";
import { resolveTheme, themeStyle } from "./themes";
import { ThemeMotif } from "./ThemeMotif";
import "./room.css";

export function RoomPage({
  data,
  hidden,
  onOpen,
  onPortraits,
  onTags,
  onCustomise,
  onSmartRoom,
}: {
  onSmartRoom?: (id: string) => void;
  data: TagSnapshot;
  hidden: boolean;
  onOpen: (id: string) => void;
  onPortraits: () => void;
  onTags: () => void;
  onCustomise: () => void;
}) {
  const [query, setQuery] = useState("");
  const counts = useMemo(() => {
    const result = new Map<string, number>();
    for (const membership of data.memberships)
      result.set(membership.tagId, (result.get(membership.tagId) ?? 0) + 1);
    return result;
  }, [data.memberships]);
  const tags = [...data.tags].sort(
    (a, b) => Number(b.pinned) - Number(a.pinned) || a.sortOrder - b.sortOrder,
  );
  const visible = tags.filter((tag) =>
    `${tag.name} ${resolveTheme(tag, data.presets).name}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <div className="room-page" hidden={hidden}>
      <header className="room-topbar">
        <span className="tags-brand">ORGANISATION</span>
        <nav aria-label="Room navigation">
          <button aria-current="page">Room</button>
          <button onClick={onPortraits}>Portraits</button>
          <button onClick={onTags}>Tags</button>
          <button onClick={onCustomise}>Customise</button>
        </nav>
      </header>
      <main className="room-main" aria-label="Room">
        <header className="room-heading">
          <div>
            <span className="tag-eyebrow">A PLACE FOR EVERY WORLD</span>
            <h1>Room</h1>
            <p>Choose a doorway. Step into a different atmosphere.</p>
          </div>
          <label className="room-search">
            Find a collection
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search names or themes…"
            />
          </label>
        </header>
        {onSmartRoom && <SmartRoomDoors onOpen={onSmartRoom} />}
        <div className="room-directory-heading">
          <span>Your doorways</span>
          <span role="status">
            {visible.length} of {tags.length} collections
          </span>
        </div>
        <div className="room-grid">
          {visible.map((tag, index) => {
            const theme = resolveTheme(tag, data.presets);
            const count = counts.get(tag.id) ?? 0;
            return (
              <button
                className="room-door"
                key={tag.id}
                style={themeStyle(theme.values, data.backgroundRoot)}
                data-theme={theme.id}
                onClick={() => onOpen(tag.id)}
                aria-label={`Enter ${tag.name}`}
              >
                <span className="room-door-art" aria-hidden="true">
                  <span className="room-door-number">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="room-door-arch">
                    <ThemeMotif motif={theme.values.motif} />
                    <span className="room-door-initial">
                      {tag.name.slice(0, 1)}
                    </span>
                    <span className="room-door-knob" />
                  </span>
                  <span className="room-door-threshold" />
                </span>
                <span className="room-door-caption">
                  <span className="room-door-theme">{theme.name}</span>
                  <span className="room-door-name">{tag.name}</span>
                  <span className="room-door-bottom">
                    <span>
                      {count} {count === 1 ? "portrait" : "portraits"}
                    </span>
                    <span>
                      Enter <span aria-hidden="true">↗</span>
                    </span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {!visible.length && (
          <div className="room-empty">
            <h2>
              {tags.length ? "No matching doorways" : "Your Room is ready"}
            </h2>
            <p>
              {tags.length
                ? "Try another collection name or theme."
                : "Create a tag and choose its theme to add your first doorway."}
            </p>
            {tags.length ? (
              <button onClick={() => setQuery("")}>Clear search</button>
            ) : (
              <button onClick={onTags}>Create a tag</button>
            )}
          </div>
        )}
        <footer className="room-footer">
          <span>One catalogue. Many worlds.</span>
          <button onClick={onTags}>Manage collections in Tags ↗</button>
        </footer>
      </main>
    </div>
  );
}
