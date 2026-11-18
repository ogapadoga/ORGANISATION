import { setNotice as setError } from "../../state/notifications";
import { userMessage } from "../../services/errors";
import { PageHeader } from "../../components/PageHeader";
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
import { EditingModeControl } from "../../components/EditingModeControl";
import type { NameEditingMode } from "../name-editing/useNameEditing";
import type { FolderLinkingMode } from "../folder-linking/useFolderLinking";
import type { PhotoInstallationMode } from "../photo-installation/usePhotoInstallation";

export function BoardsPage({
  name,
  savedSort,
  onSettingsSaved,
  hidden,
  installation,
  naming,
  linking,
  photoRevision,
  searchTarget,
}: {
  installation: PhotoInstallationMode;
  naming: NameEditingMode;
  linking: FolderLinkingMode;
  photoRevision: number;
  searchTarget?: { id: string; request: number };
  name: string;
  savedSort: unknown;
  onBack: () => void;
  onSettingsSaved: () => Promise<unknown>;
  onCustomise: () => void;
  hidden: boolean;
}) {
  const [items, setItems] = useState<Board[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<BoardSort>(
    savedSort === "manual" || savedSort === "title" ? savedSort : "updated",
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Board | null | undefined>(undefined);
  const [menu, setMenu] = useState<Board | null>(null);
  const [deleting, setDeleting] = useState<Board | null>(null);
  const [settings, setSettings] = useState(false);

  const scrollRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0, top: 0 });
  const deferredQuery = useDeferredValue(query);
  const latestLoad = useRef(0);
  const openedRequest = useRef<number | undefined>(undefined);
  const reload = useCallback(async () => {
    const request = ++latestLoad.current;
    try {
      const next = await boards.load();
      if (request !== latestLoad.current) return;
      setItems(next);
      setLoaded(true);
      setLoadError("");
      return next;
    } catch (e) {
      if (request === latestLoad.current) throw e;
    }
  }, []);
  useEffect(() => {
    if (hidden) return;
    let current = true;
    void reload()
      .then((rows) => {
        if (
          !current ||
          !rows ||
          !searchTarget ||
          openedRequest.current === searchTarget.request
        )
          return;
        openedRequest.current = searchTarget.request;
        const board = rows.find((b) => b.id === searchTarget.id);
        if (board) {
          setSelected(board.id);
          setEditing(board);
        } else setError("This board item is no longer available.", "warning");
      })
      .catch((e) => {
        setLoadError(userMessage(e));
        setError(userMessage(e), "error");
      });
    return () => {
      current = false;
    };
  }, [reload, photoRevision, hidden, searchTarget]);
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
          setError(userMessage(e), "error");
          return false;
        }
        try {
          await reload();
        } catch (e) {
          setError(
            `Operation completed, but the view could not refresh. ${userMessage(e)}`,
            "error",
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
      .catch((e) => setError(userMessage(e), "error"));
  };
  const move = (id: string, before: string | null) => {
    void act(() => boards.move(id, before));
  };
  const menuIndex = items.findIndex((p) => p.id === menu?.id);
  return (
    <div className="app boards-page" hidden={hidden}>
      <div className="boards-header">
        <PageHeader
          title={name}
          actions={
            <>
              <button
                className="icon-button"
                aria-label="Category settings"
                title="Rename category"
                onClick={() => setSettings(true)}
              >
                <Icon name="settings" />
              </button>
            </>
          }
        />
        <div className="boards-toolbar catalogue-controls">
          <EditingModeControl
            installation={installation}
            naming={naming}
            linking={linking}
          />
          <label className="search boards-search">
            <Icon name="search" />
            <input
              aria-label="Search boards"
              placeholder="Search boards…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (scrollRef.current) scrollRef.current.scrollTop = 0;
              }}
            />
            {query && (
              <button aria-label="Clear search" onClick={() => setQuery("")}>
                <Icon name="close" size={16} />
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
        </div>
      </div>
      <main
        className="boards-scroll"
        aria-label={name}
        ref={scrollRef}
        onScroll={(e) =>
          setViewport((v) => ({ ...v, top: e.currentTarget.scrollTop }))
        }
      >
        {!loaded ? (
          <div className="boards-empty">{loadError || "Opening boards…"}</div>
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
