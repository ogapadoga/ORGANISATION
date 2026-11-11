import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { boards, type Board } from "../../services/boards";
import { catalogue } from "../../services/catalogue";
import { runWorkspaceTask } from "../workspace/pending";
import { boardFolders } from "../../services/folders";
import { useFolderActions } from "../../state/useFolderActions";
import type { FolderStatus } from "../../types/domain";
import { PortraitDialog } from "../../components/PortraitDialog";
import { SettingsDialog } from "../../components/SettingsDialog";
import { DeleteDialog } from "../../components/DeleteDialog";
import { ActionsMenu } from "../../components/ActionsMenu";
import { Icon } from "../../components/Icon";
import { BoardCard } from "./BoardCard";
import { boardLayout, visibleBoards, type BoardSort } from "./boardLayout";
import "./boards.css";
import { EditingModeToggles } from "../name-editing/EditingModeToggles";
import type { NameEditingMode } from "../name-editing/useNameEditing";
import type { FolderLinkingMode } from "../folder-linking/useFolderLinking";
import type { PhotoInstallationMode } from "../photo-installation/usePhotoInstallation";

export function BoardsPage({
  name,
  savedSort,
  onBack,
  onSettingsSaved,
  onCustomise,
  hidden,
  installation,
  naming,
  linking,
  photoRevision,
}: {
  installation: PhotoInstallationMode;
  naming: NameEditingMode;
  linking: FolderLinkingMode;
  photoRevision: number;
  name: string;
  savedSort: unknown;
  onBack: () => void;
  onSettingsSaved: () => Promise<unknown>;
  onCustomise: () => void;
  hidden: boolean;
}) {
  const [items, setItems] = useState<Board[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<BoardSort>(
    savedSort === "manual" || savedSort === "title" ? savedSort : "updated",
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Board | null | undefined>(undefined);
  const [menu, setMenu] = useState<Board | null>(null);
  const [deleting, setDeleting] = useState<Board | null>(null);
  const [settings, setSettings] = useState(false);
  const [error, setError] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0, top: 0 });
  const deferredQuery = useDeferredValue(query);
  const latestLoad = useRef(0);
  const reload = useCallback(async () => {
    const request = ++latestLoad.current;
    try {
      const next = await boards.load();
      if (request !== latestLoad.current) return;
      setItems(next);
      setLoaded(true);
      return next;
    } catch (e) {
      if (request === latestLoad.current) throw e;
    }
  }, []);
  useEffect(() => {
    void reload().catch((e) => setError(String(e)));
  }, [reload, photoRevision]);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() =>
      setViewport((v) => ({
        ...v,
        width: el.clientWidth,
        height: el.clientHeight,
      })),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const act = useCallback(
    async (action: () => Promise<unknown>) => {
      return runWorkspaceTask(async () => {
        try {
          await action();
        } catch (e) {
          setError(String(e));
          return false;
        }
        try {
          await reload();
        } catch (e) {
          setError(
            `Operation completed, but the view could not refresh. ${String(e)}`,
          );
        }
        return true;
      });
    },
    [reload],
  );
  const folder = useFolderActions<Board>(
    reload,
    setError,
    setEditing,
    boardFolders,
  );
  const updateStatus = useCallback(
    (id: string, path: string, status: FolderStatus) =>
      setItems((list) =>
        list.map((p) =>
          p.id === id && p.linkedFolderPath === path
            ? { ...p, lastFolderStatus: status }
            : p,
        ),
      ),
    [],
  );
  const filtered = useMemo(
    () => visibleBoards(items, deferredQuery, sort),
    [items, deferredQuery, sort],
  );
  const layout = boardLayout(
    viewport.width,
    filtered.length,
    viewport.top,
    viewport.height,
  );
  const reorder = sort === "manual" && !query.trim();
  const rows = [];
  for (let row = layout.start; row < layout.end; row++) rows.push(row);
  const changeSort = (value: BoardSort) => {
    setSort(value);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    void catalogue
      .settings({ boards_sort: value })
      .then(onSettingsSaved)
      .catch((e) => setError(String(e)));
  };
  const move = (id: string, before: string | null) => {
    void act(() => boards.move(id, before));
  };
  const menuIndex = items.findIndex((p) => p.id === menu?.id);
  return (
    <div className="app boards-page" hidden={hidden}>
      <header className="masthead boards-header">
        <div className="brand">
          <span>PORTRAITS</span>
          <small>People. Organized.</small>
          <button className="page-link" onClick={onBack}>
            ‹ Portraits
          </button>
          <button className="page-link" onClick={onCustomise}>
            Customise
          </button>
          <span className="boards-category" title={name}>
            {name}
          </span>
        </div>
        <div className="title-column">
          <h1>ORGANISATION</h1>
        </div>
        <div className="top-actions">
          <EditingModeToggles
            installation={installation}
            naming={naming}
            linking={linking}
          />
          <button
            className="icon-button"
            aria-label="Category settings"
            title="Rename category"
            onClick={() => setSettings(true)}
          >
            <Icon name="settings" />
          </button>
          <button
            className="icon-button"
            aria-label="Show portraits"
            title="Show portraits"
            onClick={onBack}
          >
            <Icon name="grid" />
          </button>
        </div>
        <label className="search boards-search">
          <Icon name="search" />
          <input
            aria-label="Search boards"
            placeholder="Search your notes, projects, ideas…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (scrollRef.current) scrollRef.current.scrollTop = 0;
            }}
          />
          {query && (
            <button aria-label="Clear search" onClick={() => setQuery("")}>
              ×
            </button>
          )}
        </label>
        <div className="tools boards-tools">
          <label className="board-sort">
            <span>Sort by:</span>
            <select
              aria-label="Sort items"
              value={sort}
              onChange={(e) => changeSort(e.target.value as BoardSort)}
            >
              <option value="updated">Recently updated</option>
              <option value="manual">Manual order</option>
              <option value="title">Title A–Z</option>
            </select>
          </label>
          <button className="add-button" onClick={() => setEditing(null)}>
            <Icon name="plus" /> New item
          </button>
        </div>
      </header>
      <main
        className="boards-scroll"
        aria-label={name}
        ref={scrollRef}
        onScroll={(e) =>
          setViewport((v) => ({ ...v, top: e.currentTarget.scrollTop }))
        }
      >
        {!loaded ? (
          <div className="boards-empty">{error || "Opening boards…"}</div>
        ) : !filtered.length ? (
          <div className="boards-empty">
            <h2>
              {query
                ? "No matching items"
                : `Your ${name.toLocaleLowerCase()} start here`}
            </h2>
            <p>
              {query
                ? "Try another name, title or note."
                : "Create an item, choose a cover and link a folder."}
            </p>
            <button className="add-button" onClick={() => setEditing(null)}>
              + New item
            </button>
          </div>
        ) : (
          <div
            role="listbox"
            aria-label={`${name} items`}
            className="boards-grid"
            style={{ height: layout.totalHeight }}
          >
            {rows.map((row) => (
              <div
                className="boards-row"
                key={row}
                style={{
                  top: row * layout.rowHeight,
                  height: layout.cardHeight,
                  gridTemplateColumns: `repeat(${layout.columns},minmax(0,1fr))`,
                }}
              >
                {filtered
                  .slice(row * layout.columns, (row + 1) * layout.columns)
                  .map((p) => (
                    <BoardCard
                      key={p.id}
                      item={p}
                      selected={selected === p.id}
                      onSelect={setSelected}
                      onOpen={(p) => {
                        void folder.open(p);
                      }}
                      onMenu={setMenu}
                      onMove={move}
                      reorder={reorder}
                      onStatus={updateStatus}
                    />
                  ))}
              </div>
            ))}
          </div>
        )}
      </main>
      <footer className="footer">
        <span>
          {filtered.length}
          {query ? ` / ${items.length} matches` : ` items · ${name}`}
        </span>
        <span
          className={
            installation.enabled || naming.enabled || linking.enabled
              ? "photo-install-hint"
              : undefined
          }
          role={
            installation.enabled || naming.enabled || linking.enabled
              ? "status"
              : undefined
          }
        >
          {linking.enabled
            ? linking.status
            : naming.enabled
              ? naming.status
              : installation.enabled
                ? installation.status
                : reorder
                  ? "Drag to reorder · right-click for actions"
                  : "Choose Manual order to rearrange items"}
        </span>
      </footer>
      {error && (
        <div className="toast" role="status" onClick={() => setError("")}>
          {error}
        </div>
      )}
      {editing !== undefined && (
        <PortraitDialog
          portrait={editing}
          sectionId="boards"
          sections={[]}
          onClose={() => setEditing(undefined)}
          onSaved={reload}
          board={{
            displayTitle: editing?.displayTitle ?? "",
            save: boards.save,
          }}
        />
      )}
      {settings && (
        <SettingsDialog
          sections={[]}
          showFolder
          boardsName={name}
          onClose={() => setSettings(false)}
          onSaved={onSettingsSaved}
        />
      )}
      {deleting && (
        <DeleteDialog
          itemLabel="board"
          name={deleting.displayName}
          onClose={() => setDeleting(null)}
          onDelete={() => act(() => boards.delete(deleting.id))}
        />
      )}
      {menu && (
        <ActionsMenu
          name={menu.displayName}
          onClose={() => setMenu(null)}
          actions={[
            {
              label: "Open folder",
              disabled: !menu.linkedFolderPath,
              run: () => {
                void folder.open(menu);
              },
            },
            {
              label: menu.linkedFolderPath ? "Relink Folder" : "Link Folder",
              run: () => {
                void folder.relink(menu);
              },
            },
            {
              label: "Copy folder path",
              disabled: !menu.linkedFolderPath,
              run: () => {
                void folder.copy(menu);
              },
            },
            {
              label: "Refresh folder status",
              disabled: !menu.linkedFolderPath,
              run: () => {
                void folder.refresh(menu);
              },
            },
            { label: "Edit item", run: () => setEditing(menu) },
            { label: "Replace cover image", run: () => setEditing(menu) },
            {
              label: "Move earlier",
              disabled: !reorder || menuIndex <= 0,
              run: () => move(menu.id, items[menuIndex - 1].id),
            },
            {
              label: "Move later",
              disabled: !reorder || menuIndex === items.length - 1,
              run: () => move(menu.id, items[menuIndex + 2]?.id ?? null),
            },
            {
              label: "Delete card",
              danger: true,
              run: () => setDeleting(menu),
            },
          ]}
        />
      )}
    </div>
  );
}
