import { userMessage } from "../../services/errors";
import {
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useCtrlWheelSize } from "../portrait-size/useCtrlWheelSize";
import { WorkspaceContext } from "../workspace/WorkspaceContext";
import { SelectionContext } from "../workspace/useSelection";
import type { ViewState } from "../workspace/types";
import type { Portrait, Section } from "../../types/domain";
import type { CardProps } from "../../components/PortraitCard";
import type { Tag, TagSnapshot } from "./types";
import { VirtualPeople } from "./VirtualPeople";
import { TagSettings } from "./TagSettings";
import { resolveTheme, themeStyle, themeRatio } from "./themes";
import { TagContext } from "./TagContext";
import { chipHeight } from "./types";
import { ThemeEditor } from "./ThemeEditor";
import { PeoplePicker } from "./PeoplePicker";
import type { TagView } from "./viewPreferences";
import { ThemeMotif } from "./ThemeMotif";
import { RoomBackdrop } from "./RoomBackdrop";
import { tagsApi } from "./service";
/** Matches the saved tag view size accepted by the settings validator. */
const TAG_SIZE_LIMITS = { min: 72, max: 240 };
export function TagPage({
  tag,
  data,
  people,
  sections,
  selectedId,
  cardProps,
  onBack,
  backLabel = "← Collections",
  onRoom,
  onSaved,
  onDeleteAll,
  view,
  onView,
  editingModes,
  status,
  restored,
}: {
  view: TagView;
  onView: (v: TagView) => void;
  editingModes: ReactNode;
  status: string;
  restored?: (ViewState & { token: number }) | null;
  tag: Tag;
  data: TagSnapshot;
  people: Portrait[];
  sections: Section[];
  selectedId: string | null;
  cardProps: Omit<CardProps, "portrait" | "selected">;
  onBack: () => void;
  backLabel?: string;
  onRoom?: () => void;
  onSaved: () => Promise<unknown>;
  onDeleteAll: () => void;
}) {
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("");
  const [secondary, setSecondary] = useState("");
  const sort = view.sort ?? "name";
  const size = view.size;
  const [theming, setTheming] = useState<"theme" | "background" | null>(null);
  const [assigning, setAssigning] = useState(false);
  const tagContext = useContext(TagContext);
  const theme = resolveTheme(tag, data.presets);
  const v = theme.values;
  const [editing, setEditing] = useState(false);
  const [orderError, setOrderError] = useState("");
  const workspace = useContext(WorkspaceContext),
    selection = useContext(SelectionContext);
  const worldRef = useRef<HTMLElement>(null);
  useCtrlWheelSize(
    worldRef,
    size ?? v.cardSize,
    (next) => onView({ ...view, size: next }),
    TAG_SIZE_LIMITS,
  );
  useEffect(() => {
    if (!restored || restored.tagId !== tag.id) return;
    setQuery(restored.query);
    setSource(restored.tagSource ?? "");
    setSecondary(restored.tagSecondary ?? "");
    let frame = 0,
      attempt = 0;
    const scroll = () => {
      const el = document.querySelector<HTMLElement>(".tag-people-scroll");
      if (el) {
        el.scrollTop = restored.top;
        el.scrollLeft = restored.left;
      } else if (attempt++ < 6) frame = requestAnimationFrame(scroll);
    };
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(scroll);
    });
    return () => cancelAnimationFrame(frame);
  }, [restored, tag.id]);
  const order = useMemo(
    () =>
      new Map(
        data.memberships
          .filter((m) => m.tagId === tag.id)
          .map((m) => [m.portraitId, m.sortOrder]),
      ),
    [data.memberships, tag.id],
  );
  const members = useMemo(
    () => people.filter((p) => p.tagIds?.includes(tag.id)),
    [people, tag.id],
  );
  const shown = members
    .filter(
      (p) =>
        (!workspace?.matches || workspace.matches(p)) &&
        (!source || p.sectionId === source) &&
        (!secondary || p.tagIds?.includes(secondary)) &&
        `${p.displayName} ${p.notes}`
          .toLowerCase()
          .includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      sort === "name"
        ? a.displayName.localeCompare(b.displayName)
        : sort === "reverse"
          ? b.displayName.localeCompare(a.displayName)
          : sort === "created"
            ? b.createdAt.localeCompare(a.createdAt)
            : sort === "updated"
              ? b.updatedAt.localeCompare(a.updatedAt)
              : sort === "manual"
                ? (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)
                : a.sectionId.localeCompare(b.sectionId) ||
                  a.sortOrder - b.sortOrder,
    );
  return (
    <>
      <main
        ref={worldRef}
        className="tag-world"
        data-theme={theme.id}
        data-header={v.header}
        data-frame={v.frame}
        data-texture={v.texture}
        data-room-image={v.backgroundImage ? "true" : undefined}
        style={themeStyle(v, data.backgroundRoot)}
        aria-label={`Collection ${tag.name}`}
      >
        <RoomBackdrop values={v} backgroundRoot={data.backgroundRoot} />
        <div className="tag-world-nav">
          <button onClick={onBack}>{backLabel}</button>
          <span>ORGANISATION / COLLECTIONS</span>
          <div>
            {onRoom && <button onClick={onRoom}>Room</button>}
            <details className="tag-editing-modes">
              <summary>Editing modes</summary>
              {editingModes}
            </details>
            <button onClick={() => setAssigning(true)}>Assign people</button>
            <button onClick={() => setTheming("theme")}>Theme</button>
            <button onClick={() => setTheming("background")}>Background</button>
            <button onClick={() => setEditing(true)}>
              Collection settings
            </button>
            <button
              type="button"
              className="delete-all-button"
              disabled={!members.length}
              onClick={onDeleteAll}
            >
              Delete all
            </button>
          </div>
        </div>
        <header className="tag-world-header">
          <ThemeMotif motif={v.motif} />
          <span className="tag-eyebrow">
            {members.length} PEOPLE · ONE COLLECTION
          </span>
          <h1>{tag.name}</h1>
          {tag.description && <p>{tag.description}</p>}
        </header>
        <div className="tag-world-tools">
          {workspace?.openTools && (
            <div className="workspace-selection-banner">
              <button onClick={() => workspace.openTools?.("filters")}>
                Filters
              </button>
              <button onClick={() => workspace.openTools?.("views")}>
                Saved views
              </button>
              <button
                aria-pressed={selection?.enabled ?? false}
                onClick={() => selection?.setEnabled(!selection.enabled)}
              >
                Select portraits
              </button>
              <button onClick={() => workspace.openTools?.("bulk")}>
                Edit {selection?.ids.size ?? 0} selected
              </button>
              <button onClick={() => workspace.openTools?.("compare")}>
                Compare
              </button>
              <button onClick={() => workspace.openTools?.("export")}>
                Contact sheet
              </button>
            </div>
          )}
          <input
            aria-label="Search collection people"
            placeholder="Search people…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <label>
            Sort
            <select
              aria-label="Sort"
              value={sort}
              onChange={(e) => onView({ ...view, sort: e.target.value })}
            >
              <option value="name">Name A–Z</option>
              <option value="reverse">Name Z–A</option>
              <option value="created">Recently added</option>
              <option value="updated">Recently edited</option>
              <option value="column">Original column / order</option>
              <option value="manual">
                Manual collection order (drag cards)
              </option>
            </select>
          </label>
          <label>
            Source column
            <select
              aria-label="Source column"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            >
              <option value="">All columns</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Also tagged
            <select
              value={secondary}
              onChange={(e) => setSecondary(e.target.value)}
            >
              <option value="">Any collection</option>
              {data.tags
                .filter((t) => t.id !== tag.id)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
            </select>
          </label>
          <label>
            View size
            <input
              aria-label="Collection portrait size"
              type="range"
              min={TAG_SIZE_LIMITS.min}
              max={TAG_SIZE_LIMITS.max}
              value={size ?? v.cardSize}
              onChange={(e) =>
                onView({ ...view, size: Number(e.target.value) })
              }
            />
          </label>
        </div>
        {shown.length ? (
          <VirtualPeople
            key={`${tag.id}-${query}-${source}-${secondary}-${sort}`}
            people={shown}
            size={size ?? v.cardSize}
            gap={
              v.gap *
              (v.density === "compact"
                ? 0.8
                : v.density === "spacious"
                  ? 1.2
                  : 1)
            }
            columns={v.columns}
            ratio={themeRatio(v)}
            padding={v.padding}
            extraHeight={
              v.nameSize * 2.8 +
              chipHeight(tagContext?.visibility ?? "hide") +
              (v.showSource ? 20 : 0) +
              (v.showId ? 20 : 0) +
              (v.frame === "gallery" ? 14 : v.frame === "editorial" ? 12 : 0) +
              14
            }
            selectedId={selectedId}
            cardProps={{
              ...cardProps,
              reorderEnabled:
                sort === "manual" && !query && !source && !secondary,
              onMove: async (id, _section, before) => {
                if (!before) return;
                setOrderError("");
                try {
                  await tagsApi.movePerson(tag.id, id, before);
                  await onSaved();
                } catch (e) {
                  setOrderError(userMessage(e));
                }
              },
              onMoveMany: (ids, _section, before) => {
                void workspace?.run({
                  kind: "reorderTag",
                  ids,
                  tagId: tag.id,
                  beforeId: before,
                });
              },
            }}
            caption={(p) => (
              <>
                {v.showSource && (
                  <small className="tag-source">
                    <i
                      style={{
                        background: sections.find((s) => s.id === p.sectionId)
                          ?.color,
                      }}
                    />
                    {sections.find((s) => s.id === p.sectionId)?.name}
                  </small>
                )}
                {v.showId && (
                  <small className="tag-source">
                    ID {p.id.slice(0, 8).toUpperCase()}
                  </small>
                )}
              </>
            )}
          />
        ) : (
          <div className="tag-empty">
            <h2>
              {members.length
                ? "No people match these filters"
                : "No people currently use this collection"}
            </h2>
            <p>
              Assign this collection from a portrait’s collection button or edit
              view.
            </p>
            <button onClick={() => setAssigning(true)}>Assign people</button>
            <button onClick={() => setEditing(true)}>Edit collection</button>
            <button onClick={() => setTheming("theme")}>Change theme</button>
          </div>
        )}
        <footer className="tag-world-footer">
          <span>
            {shown.length} shown · {members.length} people in this collection
          </span>
          <span role="status">{orderError || status}</span>
        </footer>
      </main>
      {theming && (
        <ThemeEditor
          tag={tag}
          data={data}
          people={members.length ? members : people}
          onClose={() => setTheming(null)}
          onSaved={onSaved}
          mode={theming}
        />
      )}
      {assigning && (
        <PeoplePicker
          people={people}
          sections={sections}
          tag={tag}
          onClose={() => setAssigning(false)}
          onSaved={onSaved}
        />
      )}
      {editing && (
        <TagSettings
          tag={tag}
          presets={data.presets}
          folders={data.folders}
          onClose={() => setEditing(false)}
          onSaved={onSaved}
        />
      )}
    </>
  );
}
