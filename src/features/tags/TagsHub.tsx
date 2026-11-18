import { userMessage } from "../../services/errors";
import { Icon } from "../../components/Icon";
import { CollectionTabs } from "./CollectionTabs";
import { PageHeader } from "../../components/PageHeader";
import { ThemePreview } from "./ThemePreview";
import { useMemo, useRef, useState } from "react";
import { ThemeEditor } from "./ThemeEditor";
import { PeoplePicker } from "./PeoplePicker";
import { TagAssignment } from "./TagAssignment";
import { TagOperations } from "./TagOperations";
import type { Portrait, Section } from "../../types/domain";
import { ProtectedDeleteModal } from "../../components/ProtectedDeleteModal";
import { CollectionFolderDialog } from "./CollectionFolderDialog";
import type { CollectionFolder } from "./types";
import { TagSettings } from "./TagSettings";
import { tagsApi } from "./service";
import { type ChipVisibility, type Tag, type TagSnapshot } from "./types";
export function TagsHub({
  data,
  sections,
  folderScope,
  onFolderScope,
  sort,
  onSort,
  people,
  onOpen,
  onRoom,
  onSaved,
  visibility,
  onVisibility,
}: {
  sections: Section[];
  folderScope: string;
  onFolderScope: (id: string) => void;
  sort: string;
  onSort: (sort: string) => void;
  data: TagSnapshot;
  people: Portrait[];
  onOpen: (id: string) => void;
  onBack: () => void;
  onCustomise: () => void;
  onRoom: () => void;
  onSaved: () => Promise<unknown>;
  visibility: ChipVisibility;
  onVisibility: (v: ChipVisibility) => void;
}) {
  const [query, setQuery] = useState("");
  const [theming, setTheming] = useState<Tag | null>(null);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [operation, setOperation] = useState<{
    tag: Tag;
    kind: "merge" | "duplicate";
  } | null>(null);
  const [more, setMore] = useState<string | null>(null);
  const dragId = useRef<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    id: string;
    after: boolean;
  } | null>(null);
  function clearDrag() {
    dragId.current = null;
    setDragging(null);
    setDropTarget(null);
  }
  async function reorder(id: string, target: string, after = false) {
    if (id === target || busy || !canOrder) return;
    const ids = tags.map((tag) => tag.id).filter((tag) => tag !== id);
    const index = ids.indexOf(target);
    if (!tags.some((tag) => tag.id === id) || index < 0) return;
    ids.splice(index + Number(after), 0, id);
    if (ids.every((value, i) => value === tags[i].id)) return;
    setBusy(true);
    setError("");
    try {
      await tagsApi.order(ids);
      onSort("manual");
      await onSaved();
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const [pinned, setPinned] = useState(false);
  const [folderDialog, setFolderDialog] = useState<
    CollectionFolder | null | undefined
  >();
  const folders = data.folders ?? [];
  const folderNames = new Map(folders.map((f) => [f.id, f.name]));
  const scope =
    (folders.length > 0 && folderScope === "unfiled") ||
    folderNames.has(folderScope)
      ? folderScope
      : "all";
  const activeFolder = folders.find((f) => f.id === scope);
  const canOrder = !query.trim() && !pinned && scope === "all";
  const [editing, setEditing] = useState<Tag | null | undefined>();
  const [deleting, setDeleting] = useState<Tag | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of people)
      for (const id of p.tagIds ?? []) map.set(id, (map.get(id) ?? 0) + 1);
    return map;
  }, [people]);
  const tags = data.tags
    .filter(
      (t) =>
        (scope === "all" ||
          (scope === "unfiled" ? !t.folderId : t.folderId === scope)) &&
        (!pinned || t.pinned) &&
        `${t.name} ${t.description}`
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        (sort === "manual" ? 0 : Number(b.pinned) - Number(a.pinned)) ||
        (sort === "name"
          ? a.name.localeCompare(b.name)
          : sort === "count"
            ? (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0)
            : sort === "updated"
              ? b.updatedAt.localeCompare(a.updatedAt)
              : a.sortOrder - b.sortOrder),
    );
  return (
    <div className="tags-hub">
      <main className="tags-hub-main" aria-label="Collections Hub">
        <PageHeader
          title="Collections"
          tabs={
            <CollectionTabs
              room={false}
              onCollections={() => undefined}
              onRoom={onRoom}
            />
          }
          description="People can belong in more than one story."
          actions={
            <>
              <button onClick={() => setFolderDialog(null)}>New folder</button>
              <button onClick={() => setPicking(true)}>Add people</button>
              <button className="primary" onClick={() => setEditing(null)}>
                + Add collection
              </button>
            </>
          }
        />
        <div className="tags-hub-tools">
          <input
            aria-label="Search all collections"
            placeholder="Search collections and descriptions…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {folders.length > 0 && (
            <label>
              Browse folder
              <select
                value={scope}
                onChange={(e) => onFolderScope(e.target.value)}
              >
                <option value="all">All collections</option>
                <option value="unfiled">Unfiled</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {activeFolder && (
            <button onClick={() => setFolderDialog(activeFolder)}>
              Manage folder
            </button>
          )}
          <label>
            Sort
            <select value={sort} onChange={(e) => onSort(e.target.value)}>
              <option value="manual">Manual order</option>
              <option value="name">Name A–Z</option>
              <option value="count">Most people</option>
              <option value="updated">Recently edited</option>
            </select>
          </label>
          <label className="tag-check">
            <input
              type="checkbox"
              checked={pinned}
              onChange={(e) => setPinned(e.target.checked)}
            />
            Pinned only
          </label>
          <label>
            Collections on cards
            <select
              value={visibility}
              onChange={(e) => onVisibility(e.target.value as ChipVisibility)}
            >
              <option value="hide">Hide collections</option>
              <option value="first">First collection</option>
              <option value="three">First 3 collections</option>
              <option value="all">All that fit</option>
            </select>
          </label>
        </div>
        <p className="tag-order-hint" role="status">
          {busy
            ? "Saving…"
            : canOrder
              ? "Drag a box to arrange your collections. Your order is saved automatically."
              : scope !== "all"
                ? "Use All collections to change the manual order."
                : "Clear search and turn off Pinned only to arrange all collections."}
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="tag-hub-grid">
          {tags.map((t) => (
            <article
              key={t.id}
              className="tag-hub-card"
              data-tag-id={t.id}
              data-dragging={dragging === t.id || undefined}
              data-drop={
                dropTarget?.id === t.id
                  ? dropTarget.after
                    ? "after"
                    : "before"
                  : undefined
              }
              draggable={canOrder && !busy}
              onDragStart={(e) => {
                if (!canOrder || busy) {
                  e.preventDefault();
                  return;
                }
                dragId.current = t.id;
                setDragging(t.id);
                e.dataTransfer.setData("application/x-organisation-tag", t.id);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setDragImage(e.currentTarget, 40, 40);
              }}
              onDragEnd={clearDrag}
              onDragOver={(e) => {
                if (
                  canOrder &&
                  !busy &&
                  dragId.current &&
                  dragId.current !== t.id &&
                  e.dataTransfer.types.includes(
                    "application/x-organisation-tag",
                  )
                ) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  const box = e.currentTarget.getBoundingClientRect();
                  setDropTarget({
                    id: t.id,
                    after: e.clientX > box.left + box.width / 2,
                  });
                }
              }}
              onDragLeave={(e) => {
                if (
                  !(e.relatedTarget instanceof Node) ||
                  !e.currentTarget.contains(e.relatedTarget)
                )
                  setDropTarget(null);
              }}
              onDrop={(e) => {
                const id = e.dataTransfer.getData(
                  "application/x-organisation-tag",
                );
                if (canOrder && !busy && id && id === dragId.current) {
                  e.preventDefault();
                  const box = e.currentTarget.getBoundingClientRect();
                  void reorder(id, t.id, e.clientX > box.left + box.width / 2);
                }
                clearDrag();
              }}
            >
              <ThemePreview
                tag={t}
                presets={data.presets}
                backgroundRoot={data.backgroundRoot}
                onOpen={() => onOpen(t.id)}
              />
              <div className="tag-hub-card-body">
                <div className="tag-card-heading">
                  <h2>
                    <button onClick={() => onOpen(t.id)}>{t.name}</button>
                  </h2>
                  <span>{counts.get(t.id) ?? 0} people</span>
                </div>
                {t.folderId && scope === "all" && (
                  <small>{folderNames.get(t.folderId)}</small>
                )}
                <p>{t.description || "A collection waiting to take shape."}</p>
                <div className="tag-card-actions">
                  {canOrder && (
                    <button
                      className="tag-drag-handle"
                      aria-label={`Reorder ${t.name}`}
                      title="Drag the box to reorder, or use Move earlier/later in More"
                    >
                      ⠿
                    </button>
                  )}
                  <button onClick={() => onOpen(t.id)}>
                    Open collection ↗
                  </button>
                  <button onClick={() => setEditing(t)}>Edit</button>
                  <button
                    aria-label={`${t.pinned ? "Unpin" : "Pin"} ${t.name}`}
                    aria-pressed={t.pinned}
                    onClick={async () => {
                      try {
                        await tagsApi.save({ ...t, pinned: !t.pinned });
                        await onSaved();
                      } catch (e) {
                        setError(userMessage(e));
                      }
                    }}
                  >
                    <Icon name="pin" />
                  </button>
                  <button
                    aria-label={`More options for ${t.name}`}
                    aria-expanded={more === t.id}
                    onClick={() => setMore(more === t.id ? null : t.id)}
                  >
                    More
                  </button>
                </div>
                {more === t.id && (
                  <div className="tag-more-actions">
                    <button
                      onClick={() => {
                        setTheming(t);
                        setMore(null);
                      }}
                    >
                      Edit theme
                    </button>
                    <button
                      onClick={() => {
                        setOperation({ tag: t, kind: "duplicate" });
                        setMore(null);
                      }}
                    >
                      Duplicate collection
                    </button>
                    <button
                      disabled={data.tags.length < 2}
                      onClick={() => {
                        setOperation({ tag: t, kind: "merge" });
                        setMore(null);
                      }}
                    >
                      Merge into…
                    </button>
                    <button
                      disabled={
                        !canOrder ||
                        busy ||
                        tags.findIndex((x) => x.id === t.id) === 0
                      }
                      onClick={() => {
                        const index = tags.findIndex((x) => x.id === t.id);
                        if (index > 0) void reorder(t.id, tags[index - 1].id);
                      }}
                    >
                      Move earlier
                    </button>
                    <button
                      disabled={!canOrder || busy || tags.at(-1)?.id === t.id}
                      onClick={() => {
                        const index = tags.findIndex((x) => x.id === t.id);
                        if (index < tags.length - 1)
                          void reorder(t.id, tags[index + 1].id, true);
                      }}
                    >
                      Move later
                    </button>
                    <button
                      className="danger"
                      onClick={() => {
                        setDeleting(t);
                        setMore(null);
                      }}
                    >
                      Delete collection
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
        {!tags.length && (
          <div className="tag-empty">
            <h2>
              {activeFolder && !query && !pinned
                ? "This folder is empty"
                : data.tags.length
                  ? "No matching collections"
                  : "A new way to gather people"}
            </h2>
            <p>
              {activeFolder
                ? "Create a collection here, or edit an existing collection to move it into this folder."
                : "Create a collection, assign people from any colour column, and give the collection its own atmosphere."}
            </p>
            <button onClick={() => setEditing(null)}>
              Create a collection
            </button>
          </div>
        )}
      </main>
      {folderDialog !== undefined && (
        <CollectionFolderDialog
          folder={folderDialog}
          onClose={() => setFolderDialog(undefined)}
          onSaved={async (id) => {
            await onSaved();
            onFolderScope(id || "unfiled");
          }}
        />
      )}
      {picking && (
        <PeoplePicker
          people={people}
          sections={sections}
          onSelected={setPicked}
          onClose={() => setPicking(false)}
          onSaved={onSaved}
        />
      )}
      {picked && (
        <TagAssignment
          portraitIds={picked}
          initial={
            picked.length === 1
              ? (people.find((p) => p.id === picked[0])?.tagIds ?? [])
              : []
          }
          tags={data.tags}
          onClose={() => setPicked(null)}
          onSaved={onSaved}
        />
      )}
      {theming && (
        <ThemeEditor
          tag={theming}
          data={data}
          people={people.filter((p) => p.tagIds?.includes(theming.id))}
          onClose={() => setTheming(null)}
          onSaved={onSaved}
        />
      )}
      {operation && (
        <TagOperations
          tag={operation.tag}
          tags={data.tags}
          operation={operation.kind}
          onClose={() => setOperation(null)}
          onSaved={onSaved}
        />
      )}
      {editing !== undefined && (
        <TagSettings
          tag={editing}
          presets={data.presets}
          folders={folders}
          initialFolder={activeFolder?.id}
          onClose={() => setEditing(undefined)}
          onSaved={onSaved}
        />
      )}
      {deleting && (
        <ProtectedDeleteModal
          title="Delete collection?"
          onClose={() => {
            if (!busy) setDeleting(null);
          }}
        >
          <p>
            “{deleting.name}” is assigned to {counts.get(deleting.id) ?? 0}{" "}
            people. Deleting it removes its memberships and theme configuration.
            No person records or linked folders will be deleted.
          </p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-footer">
            <button
              data-autofocus
              disabled={busy}
              onClick={() => setDeleting(null)}
            >
              Cancel
            </button>
            <button
              className="danger"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await tagsApi.delete(deleting.id);
                  await onSaved();
                  setDeleting(null);
                } catch (e) {
                  setError(userMessage(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Delete collection
            </button>
          </div>
        </ProtectedDeleteModal>
      )}
    </div>
  );
}
