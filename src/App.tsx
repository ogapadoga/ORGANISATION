import { ArchiveRail } from "./components/ArchiveRail";
import { clampPortraitSize } from "./features/portrait-size/wheelSize";
import { viewer } from "./features/image-viewer/service";
import { useAppNavigation } from "./app/useAppNavigation";
import { useImageImport } from "./app/useImageImport";
import { useViewMenu } from "./app/useViewMenu";
import { BuildDiagnostics } from "./components/BuildDiagnostics";
import { PowerContext } from "./features/power/PowerContext";
import { usePower } from "./features/power/usePower";
import { PowerPage, type PowerTab } from "./features/power/PowerPage";
import { CommandPalette } from "./features/power/CommandPalette";
import { sidebarWidth } from "./features/sidebar/SidebarResizeHandle";
import { reviewSelection } from "./features/review/selection";
import { PortraitReview } from "./features/review/PortraitReview";
import { navigatorWidth } from "./features/navigator/geometry";
import { PortraitDragProvider } from "./features/portrait-drag/PortraitDragContext";
import "./features/portrait-drag/portrait-drag.css";
import { useFolderActions } from "./state/useFolderActions";
import { useState, useCallback, useEffect, useRef, useMemo } from "react";
import { Toolbar } from "./components/Toolbar";
import { Icon } from "./components/Icon";
import { SectionColumn } from "./components/SectionColumn";
import { PortraitDialog } from "./components/PortraitDialog";
import { SettingsDialog } from "./components/SettingsDialog";
import { ActionsMenu, type MenuPosition } from "./components/ActionsMenu";
import { photoColumnCount, photoColumnKey } from "./state/columnPreferences";
import { galleryCanvasLayout } from "./state/galleryCanvasLayout";
import { RenameCategoryDialog } from "./components/RenameCategoryDialog";
import { DeleteDialog } from "./components/DeleteDialog";
import { DeleteAllDialog } from "./features/delete-all/DeleteAllDialog";
import type { DeleteReview, DeleteScope } from "./features/delete-all/types";
import { useCatalogue } from "./state/useCatalogue";
import { catalogue } from "./services/catalogue";
import type { Portrait, Section } from "./types/domain";
import "./styles/globals.css";
import { BoardsPage } from "./features/boards/BoardsPage";
import { ThumbnailAdjuster } from "./features/thumbnail/ThumbnailAdjuster";
import { commitCrop } from "./features/thumbnail/service";
import { CustomisePage } from "./features/customise/CustomisePage";
import { appearanceStyle } from "./features/customise/appearance";
import "./features/customise/thumbnail-appearance.css";
import { usePhotoInstallation } from "./features/photo-installation/usePhotoInstallation";
import type { PhotoTarget } from "./features/photo-installation/service";
import {
  NameEditingContext,
  useNameEditing,
} from "./features/name-editing/useNameEditing";
import { useFolderLinking } from "./features/folder-linking/useFolderLinking";
import { usePortraitCanvas } from "./features/portrait-size/usePortraitCanvas";
import { PortraitCanvas } from "./features/portrait-size/PortraitCanvas";
import { FitScreenContext } from "./features/portrait-size/FitScreenContext";
import { MomentumPanel } from "./features/portrait-size/MomentumPanel";
import { DeleteCategoryDialog } from "./components/DeleteCategoryDialog";
import {
  momentumPreferences,
  momentumSettings,
  type MomentumPreferences,
} from "./features/portrait-size/momentumPreferences";
import { TagContext } from "./features/tags/TagContext";
import { TagAssignment } from "./features/tags/TagAssignment";
import { TagsHub } from "./features/tags/TagsHub";
import { RoomPage } from "./features/tags/RoomPage";
import { PortraitProfile } from "./features/profile/PortraitProfile";
import { useProfileActivation } from "./features/profile/useProfileActivation";
import { EditingModeToggles } from "./features/name-editing/EditingModeToggles";
import { tagViews } from "./features/tags/viewPreferences";
import { TagPage } from "./features/tags/TagPage";
import { emptyTags, type ChipVisibility } from "./features/tags/types";
import "./features/tags/tags.css";
import "./features/tags/themes.css";
import "./styles/editorial-gallery.css";
import { PORTRAIT_ZOOM_BASE } from "./state/gridLayout";
import { BackupPage } from "./features/backups/BackupPage";
import { useAutomaticBackup } from "./features/backups/useAutomaticBackup";
import { FeedbackPage } from "./features/feedback/FeedbackPage";
import { NotesBoard } from "./features/keep-notes/NotesBoard";
import { DirectorDesk } from "./features/director/DirectorDesk";
import { ImageImportDialog } from "./features/jpg-import/ImageImportDialog";
import "./features/jpg-import/jpg-import.css";
import { useZenMode } from "./features/zen/useZenMode";
import { PortraitActionsMenu } from "./features/workspace/PortraitActionsMenu";
import { useWorkspace } from "./features/workspace/useWorkspace";
import { WorkspaceContext } from "./features/workspace/WorkspaceContext";
import { SelectionContext } from "./features/workspace/useSelection";
import { SelectionActions } from "./features/workspace/SelectionActions";
import { WorkspacePage } from "./features/workspace/WorkspacePage";
import { flushWorkspaceTasks } from "./features/workspace/pending";
import { filtersActive } from "./features/workspace/filters";
import type { ToolTab } from "./features/workspace/types";
import {
  UiThemeContext,
  interfaceTheme,
  useUiTheme,
} from "./features/customise/uiTheme";
import "./styles/dark-theme.css";
import "./styles/v2.css";
export default function App() {
  const [keepNotes, setKeepNotes] = useState(false);
  const [directorOpen, setDirectorOpen] = useState(false);
  const [tagging, setTagging] = useState<Portrait | null>(null);
  const [review, setReview] = useState<{
    ids: string[];
    initialId: string;
    projectId?: string;
    wasZen: boolean;
    scroll: { left: number; top: number };
  } | null>(null);
  const reviewScope = useRef<Portrait[]>([]);
  const rememberReviewScope = useCallback((people: Portrait[]) => {
    reviewScope.current = people;
  }, []);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [editingMode, setEditingMode] = useState<
    "photo" | "names" | "folders" | null
  >(null);
  const [zoomTool, setZoomTool] = useState(false);
  const [momentumOpen, setMomentumOpen] = useState(false);
  const closeMomentum = useCallback(() => {
    setMomentumOpen(false);
    requestAnimationFrame(() =>
      Array.from(
        document.querySelectorAll<HTMLButtonElement>(
          'button[aria-label="Momentum Pan"]',
        ),
      )
        .find((button) => button.offsetParent !== null)
        ?.focus({ preventScroll: true }),
    );
  }, []);
  const toggleZoomTool = () => {
    setEditingMode(null);
    setColourSection(null);
    setZoomTool((active) => !active);
  };
  useEffect(() => {
    if (editingMode !== null) setZoomTool(false);
  }, [editingMode]);
  const togglePhotos = useCallback(
    () => setEditingMode((mode) => (mode === "photo" ? null : "photo")),
    [],
  );
  const toggleNames = useCallback(
    () => setEditingMode((mode) => (mode === "names" ? null : "names")),
    [],
  );
  const toggleFolders = useCallback(
    () => setEditingMode((mode) => (mode === "folders" ? null : "folders")),
    [],
  );
  const [boardPhotoRevision, setBoardPhotoRevision] = useState(0);
  const {
    data,
    error,
    notice,
    setNotice,
    reload,
    act,
    persist,
    updateStatus,
    flushSettings,
  } = useCatalogue();
  const flushSettingsInBackground = useCallback(() => {
    // The writer reports failures and retains pending edits for the next retry.
    void flushSettings().catch(() => undefined);
  }, [flushSettings]);
  const laptop = data?.edition === "laptop";
  const {
    page,
    boardsVisited,
    tagPageId,
    setTagPageId,
    tagOrigin,
    setTagOrigin,
    navigate,
    openTag,
    openTagsHub,
  } = useAppNavigation({
    laptop,
    beforeNavigate: dismissPageTools,
    flushSettings,
    notify: setNotice,
  });
  const focus =
    !laptop &&
    data?.settings.last_view_mode === "focus" &&
    data.sections.some(
      (section) => section.id === data.settings.last_focused_section_id,
    )
      ? String(data.settings.last_focused_section_id)
      : null;
  const power = usePower(data, reload);
  const [studio, setStudio] = useState<{ tab: PowerTab; roomId?: string }>({
    tab: "projects",
  });
  const [commandsOpen, setCommandsOpen] = useState(false);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "k" &&
        !event.altKey
      ) {
        if (laptop || keepNotes || directorOpen) return;
        if (document.querySelector("dialog[open]")) return;
        event.preventDefault();
        setCommandsOpen(true);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [laptop, keepNotes, directorOpen]);
  const theme = interfaceTheme(data?.settings ?? {});
  useUiTheme(theme, setNotice);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<Portrait | null | undefined>(
    undefined,
  );
  const [addSection, setAddSection] = useState("blush");
  const [settings, setSettings] = useState(false);
  const [menu, setMenu] = useState<Portrait | null>(null);
  const [menuPosition, setMenuPosition] = useState<MenuPosition>();
  const openPortraitMenu = useCallback(
    (portrait: Portrait, position?: MenuPosition) => {
      setMenu(portrait);
      setMenuPosition(position);
    },
    [],
  );
  const [adjusting, setAdjusting] = useState<Portrait | null>(null);
  const [sectionMenu, setSectionMenu] = useState<Section | null>(null);
  const viewMenu = useViewMenu(() => profileActivation?.cancel());
  const [deletingCategory, setDeletingCategory] = useState<Section | null>(
    null,
  );
  const [renamingCategory, setRenamingCategory] = useState<Section | null>(
    null,
  );
  const [colourSection, setColourSection] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Portrait | null>(null);
  const [deleteReview, setDeleteReview] = useState<DeleteReview | null>(null);
  const {
    request: imageImport,
    setRequest: setImageImport,
    pick: pickImages,
    drop: droppedImages,
  } = useImageImport({ catalogue: data, focus, notify: setNotice });
  const exitZoomTool = useCallback(() => setZoomTool(false), []);
  const folder = useFolderActions(reload, setNotice, setEditing);
  const photoInstalled = useCallback(
    async (target: PhotoTarget) => {
      if (target.kind === "portrait") await reload();
      else setBoardPhotoRevision((value) => value + 1);
    },
    [reload],
  );
  const installation = usePhotoInstallation(
    !!data &&
      !directorOpen &&
      !keepNotes &&
      ["portraits", "boards", "tags"].includes(page),
    photoInstalled,
    setNotice,
    editingMode === "photo",
    togglePhotos,
  );
  const naming = useNameEditing(
    !!data &&
      !directorOpen &&
      !keepNotes &&
      ["portraits", "boards", "tags"].includes(page),
    editingMode === "names",
    toggleNames,
    photoInstalled,
    setNotice,
  );
  const linking = useFolderLinking(
    !!data &&
      !directorOpen &&
      !keepNotes &&
      ["portraits", "boards", "tags"].includes(page),
    editingMode === "folders",
    toggleFolders,
    photoInstalled,
    setNotice,
  );
  const currentSize = clampPortraitSize(
    Number(data?.settings.portrait_size) || 96,
  );
  const momentum = momentumPreferences(data?.settings ?? {});
  const changeCanvasSize = useCallback(
    (size: number) =>
      persist({ portrait_size: clampPortraitSize(size) }, [], true),
    [persist],
  );
  const canvas = usePortraitCanvas({
    active: page === "portraits" && !!data && !keepNotes && !directorOpen,
    size: currentSize,
    momentum,
    zoomTool,
    onSizeChange: changeCanvasSize,
    onExitZoomTool: exitZoomTool,
    onSaveError: setNotice,
    flushSettings,
  });
  const {
    viewport: canvasViewport,
    scale: canvasScale,
    resetViewToken,
    resetView,
    fitOnScreen,
  } = canvas;
  useEffect(() => {
    if (!laptop) return;
    const frame = requestAnimationFrame(resetView);
    return () => cancelAnimationFrame(frame);
  }, [laptop, resetView]);
  const workspace = useWorkspace({
    catalogue: data,
    canvas,
    page,
    tagId: tagPageId,
    query,
    onQuery: setQuery,
    onTagId: setTagPageId,
    navigate,
    reload,
    flush: flushSettings,
    notice: setNotice,
    persist,
  });
  const showTools = (tab: ToolTab) => {
    setEditingMode(null);
    setZoomTool(false);
    profileActivation?.cancel();
    setProfileId(null);
    workspace.openTools(tab);
  };
  const changeMomentum = (value: MomentumPreferences) => {
    canvas.updateMomentum(value);
    persist(momentumSettings(value), [], true);
  };
  const openPortrait = useCallback(
    (id: string) => {
      if (laptop) {
        const portrait = data?.portraits.find((item) => item.id === id);
        if (portrait) setEditing(portrait);
      } else setProfileId(id);
    },
    [laptop, data?.portraits],
  );
  const profileActivation = useProfileActivation(
    editingMode === null &&
      !directorOpen &&
      !keepNotes &&
      !zoomTool &&
      !workspace.selection.controller.enabled &&
      (page === "portraits" || page === "tags"),
    data?.doubleClickInterval ?? 500,
    openPortrait,
  );
  useEffect(() => {
    if (workspace.selection.controller.enabled) {
      setEditingMode(null);
      profileActivation?.cancel();
    }
  }, [workspace.selection.controller.enabled, profileActivation]);
  const {
    enabled: zenMode,
    enabledRef: zenModeRef,
    change: changeZenMode,
    reviewFullscreen,
  } = useZenMode({
    page,
    editingMode,
    colourSection,
    zoomTool,
    exitZoomTool,
    momentumOpen,
    closeMomentum,
    reviewOpen: review !== null,
    notify: setNotice,
  });
  function dismissPageTools() {
    setZoomTool(false);
    setMomentumOpen(false);
    setColourSection(null);
    profileActivation?.cancel();
    setProfileId(null);
  }
  const tagData = data?.tags ?? emptyTags;
  const tagMap = useMemo(
    () => new Map(tagData.tags.map((t) => [t.id, t])),
    [tagData.tags],
  );
  const tagVisibility = (
    ["hide", "first", "three", "all"].includes(
      String(data?.settings.tag_chip_visibility),
    )
      ? data?.settings.tag_chip_visibility
      : "first"
  ) as ChipVisibility;
  const activeTag = tagPageId ? tagMap.get(tagPageId) : undefined;
  useAutomaticBackup(data, flushSettings, setNotice);
  if (!data)
    return (
      <div className="loading" role="status">
        {error || "Opening your catalogue…"}
        {error && <BuildDiagnostics />}
        {error && (
          <button
            onClick={() => {
              void reload().catch((e) => setNotice(String(e)));
            }}
          >
            Try again
          </button>
        )}
      </div>
    );
  const { sections, portraits } = data;
  const sideWidth = sidebarWidth(
    data.settings.sidebar_width,
    window.innerWidth,
  );
  const sidebarCollapsed = data.settings.sidebar_collapsed === true;
  const profilePortrait = portraits.find((p) => p.id === profileId);
  const showFolder = data.settings.show_folder_action !== false;
  const galleryLayout = galleryCanvasLayout(
    canvasViewport.width,
    sections.map((section) => ({
      id: section.id,
      columns: photoColumnCount(
        data.settings[photoColumnKey(section.id, !!focus)],
      ),
    })),
    focus,
    canvasViewport.gap,
  );
  function reviewDeleteAll(scope: DeleteScope, name: string) {
    const targets = portraits.filter((portrait) =>
      scope.kind === "category"
        ? portrait.sectionId === scope.id
        : portrait.tagIds?.includes(scope.id),
    );
    if (!targets.length) return;
    profileActivation?.cancel();
    setProfileId(null);
    setEditingMode(null);
    setZoomTool(false);
    setColourSection(null);
    setMomentumOpen(false);
    setDeleteReview({
      scope,
      name,
      expectedIds: targets.map((portrait) => portrait.id),
    });
  }
  function setFocus(id: string | null) {
    if (laptop) return;
    setColourSection(null);
    persist({
      last_view_mode: id ? "focus" : "all",
      last_focused_section_id: id,
    });
    if (id) canvas.fitOnScreen();
  }
  function add(sectionId: string) {
    setAddSection(sectionId);
    setEditing(null);
  }
  const filtered = workspace.filtered;
  const reviewPeople =
    page === "tags" && activeTag
      ? reviewScope.current
      : filtered.filter((p) => !focus || p.sectionId === focus);
  function openReview(id?: string, override?: Portrait[], projectId?: string) {
    const scope =
      override ??
      (page === "tags" && activeTag ? reviewScope.current : reviewPeople);
    const people = scope.length ? scope : portraits.filter((p) => p.id === id);
    const first =
      id ?? people.find((p) => p.id === selected)?.id ?? people[0]?.id;
    if (!first) return;
    profileActivation?.cancel();
    canvas.stopMotion();
    setProfileId(null);
    setMenu(null);
    setEditingMode(null);
    setZoomTool(false);
    setMomentumOpen(false);
    setReview({
      ids: people.some((p) => p.id === first)
        ? people.map((p) => p.id)
        : [first, ...people.map((p) => p.id)],
      initialId: first,
      projectId,
      wasZen: zenModeRef.current,
      scroll: {
        left: canvas.galleryRef.current?.scrollLeft ?? 0,
        top: canvas.galleryRef.current?.scrollTop ?? 0,
      },
    });
  }

  return (
    <PowerContext.Provider value={power}>
      <PortraitDragProvider>
        <UiThemeContext.Provider value={theme}>
          <WorkspaceContext.Provider
            value={{
              data: workspace.data,
              busy: workspace.busy,
              run: workspace.run,
              matches: workspace.matches,
              openTools: showTools,
            }}
          >
            <SelectionContext.Provider value={workspace.selection.controller}>
              <NameEditingContext.Provider value={naming}>
                <FitScreenContext.Provider value={fitOnScreen}>
                  <TagContext.Provider
                    value={{
                      tags: tagMap,
                      visibility: tagVisibility,
                      onOpen: openTag,
                      onManage: setTagging,
                    }}
                  >
                    <div
                      className={`appearance-root archive-shell${zenMode ? " archive-zen" : ""}${sidebarCollapsed ? " archive-collapsed" : ""}`}
                      style={
                        {
                          ...appearanceStyle(data.settings),
                          "--archive-rail-width": `${sidebarCollapsed ? 64 : sideWidth}px`,
                        } as import("react").CSSProperties
                      }
                      data-ui-theme={theme}
                      onContextMenu={viewMenu.onContextMenu}
                      onKeyDown={viewMenu.onKeyDown}
                    >
                      <ArchiveRail
                        laptop={laptop}
                        page={page}
                        count={portraits.length}
                        collections={tagData.tags.length}
                        boardsName={String(
                          data.settings.boards_name || "Boards",
                        )}
                        sidebar={{
                          width: sideWidth,
                          collapsed: sidebarCollapsed,
                          onWidth: (width) =>
                            persist({ sidebar_width: width }, [], true),
                          onToggle: () => {
                            canvas.stopMotion();
                            persist({ sidebar_collapsed: !sidebarCollapsed });
                          },
                          onFlush: flushSettingsInBackground,
                          onBegin: () => {
                            canvas.stopMotion();
                            profileActivation?.cancel();
                          },
                        }}
                        onNavigate={navigate}
                        onTags={openTagsHub}
                        onImageViewer={() => {
                          void viewer
                            .open()
                            .catch((error) => setNotice(String(error)));
                        }}
                        onStudio={() => {
                          setStudio({ tab: "projects" });
                          navigate("power");
                        }}
                        onNotes={() => setKeepNotes(true)}
                        onDirector={() => setDirectorOpen(true)}
                        onSettings={() => {
                          void flushSettings()
                            .then(() => setSettings(true))
                            .catch(() => undefined);
                        }}
                        onCommands={() => setCommandsOpen(true)}
                        theme={theme}
                        onThemeChange={() =>
                          persist({
                            ui_theme: theme === "dark" ? "light" : "dark",
                            ui_palette: "minimal",
                          })
                        }
                      />
                      <div className="v2-workspace">
                        <div
                          className={`app editorial-gallery${zenMode ? " zen-mode" : ""}${sidebarCollapsed ? " sidebar-collapsed" : ""}`}
                          style={
                            {
                              "--sidebar-width": `${sidebarCollapsed ? 56 : sideWidth}px`,
                            } as import("react").CSSProperties
                          }
                          hidden={page !== "portraits"}
                        >
                          <Toolbar
                            onAdd={() => add(focus ?? sections[0].id)}
                            matchCount={
                              filtered.filter(
                                (p) => !focus || p.sectionId === focus,
                              ).length
                            }
                            laptop={laptop}
                            sidebar={{
                              width: sideWidth,
                              collapsed: sidebarCollapsed,
                              onWidth: (width) =>
                                persist({ sidebar_width: width }, [], true),
                              onToggle: () => {
                                canvas.stopMotion();
                                persist({
                                  sidebar_collapsed: !sidebarCollapsed,
                                });
                              },
                              onFlush: flushSettingsInBackground,
                              onBegin: () => {
                                canvas.stopMotion();
                                profileActivation?.cancel();
                              },
                            }}
                            onStudio={() => {
                              setStudio({ tab: "projects" });
                              navigate("power");
                            }}
                            onCommands={() => setCommandsOpen(true)}
                            onReview={() => openReview()}
                            reviewDisabled={!reviewPeople.length}
                            navigatorVisible={
                              data.settings.navigator_visible !== false
                            }
                            onNavigator={() =>
                              persist({
                                navigator_visible:
                                  data.settings.navigator_visible === false,
                              })
                            }
                            theme={theme}
                            onThemeChange={() =>
                              persist({
                                ui_theme: theme === "dark" ? "light" : "dark",
                                ui_palette: "minimal",
                              })
                            }
                            workspace={{
                              history: workspace.data.history,
                              busy: workspace.busy,
                              selected: workspace.selection.controller.ids.size,
                              selecting: workspace.selection.controller.enabled,
                              filtered: filtersActive(workspace.filters),
                              onTools: showTools,
                              onUndo: () =>
                                void workspace.run({ kind: "undo" }),
                              onRedo: () =>
                                void workspace.run({ kind: "redo" }),
                              onSelect: () => {
                                setEditingMode(null);
                                setZoomTool(false);
                                profileActivation?.cancel();
                                workspace.selection.controller.setEnabled(
                                  !workspace.selection.controller.enabled,
                                );
                              },
                            }}
                            installation={installation}
                            naming={naming}
                            linking={linking}
                            sections={sections}
                            focus={focus}
                            onFocus={setFocus}
                            onCategoryMenu={setSectionMenu}
                            query={query}
                            onQuery={setQuery}
                            onSettings={() => setSettings(true)}
                            onBoards={() => navigate("boards")}
                            onCustomise={() => navigate("customise")}
                            onTags={() => {
                              openTagsHub();
                            }}
                            onRoom={() => navigate("room")}
                            onBackups={() => navigate("backups")}
                            onFeedback={() => navigate("feedback")}
                            onNotes={() => setKeepNotes(true)}
                            onDirector={() => setDirectorOpen(true)}
                            onImportImages={() =>
                              void pickImages(focus ?? sections[0].id)
                            }
                            onDeleteAll={() => {
                              const section = sections.find(
                                (section) => section.id === focus,
                              );
                              if (section)
                                reviewDeleteAll(
                                  { kind: "category", id: section.id },
                                  section.name,
                                );
                            }}
                            deleteAllDisabled={
                              !focus ||
                              !portraits.some(
                                (portrait) => portrait.sectionId === focus,
                              )
                            }
                            onZen={() => void changeZenMode(true)}
                            onResetView={resetView}
                            zoomTool={zoomTool}
                            onZoomTool={toggleZoomTool}
                            momentumOpen={momentumOpen}
                            onMomentum={() => setMomentumOpen((open) => !open)}
                            boardsName={String(
                              data.settings.boards_name || "Boards",
                            )}
                            portraitCount={portraits.length}
                          />
                          {zenMode && (
                            <div className="zen-actions">
                              <button
                                type="button"
                                className="reset-view-button"
                                aria-label="Momentum Pan"
                                aria-expanded={momentumOpen}
                                onClick={() => setMomentumOpen((open) => !open)}
                              >
                                Momentum
                              </button>
                              <button
                                type="button"
                                className="reset-view-button zoom-tool-button"
                                aria-label="Zoom tool"
                                aria-pressed={zoomTool}
                                title="Hold and drag right to zoom in, left to zoom out. Escape exits the tool."
                                onClick={toggleZoomTool}
                              >
                                <Icon name="search" size={16} /> Zoom
                              </button>
                              <button
                                type="button"
                                className="reset-view-button"
                                onClick={resetView}
                              >
                                Reset view
                              </button>
                              <button
                                type="button"
                                className="delete-all-button"
                                disabled={
                                  !focus ||
                                  !portraits.some(
                                    (portrait) => portrait.sectionId === focus,
                                  )
                                }
                                onClick={() => {
                                  const section = sections.find(
                                    (section) => section.id === focus,
                                  );
                                  if (section)
                                    reviewDeleteAll(
                                      { kind: "category", id: section.id },
                                      section.name,
                                    );
                                }}
                              >
                                Delete all
                              </button>
                              <button
                                className="zen-exit-button"
                                aria-label="Exit Zen Mode"
                                title="Exit Zen Mode (F11 or Esc)"
                                onClick={() => void changeZenMode(false)}
                              >
                                <Icon name="zen" size={16} />
                                <span>Exit Zen</span>
                              </button>
                            </div>
                          )}
                          {momentumOpen && (
                            <MomentumPanel
                              value={momentum}
                              onChange={changeMomentum}
                              onClose={closeMomentum}
                            />
                          )}
                          <PortraitCanvas
                            navigator={{
                              visible:
                                data.settings.navigator_visible !== false,
                              width: navigatorWidth(
                                data.settings.navigator_width,
                              ),
                              sections: galleryLayout.tracks.map((track) => ({
                                ...sections.find((s) => s.id === track.id)!,
                                left: track.left,
                                width: track.width,
                              })),
                              onClose: () =>
                                persist({ navigator_visible: false }),
                              onWidth: (width) =>
                                persist({ navigator_width: width }, [], true),
                              onFlush: flushSettingsInBackground,
                            }}
                            controller={canvas}
                            focused={!!focus}
                            zoomTool={zoomTool}
                            sectionCount={sections.length}
                            sectionWidths={galleryLayout.tracks.map(
                              (track) => track.width,
                            )}
                            onDropImages={droppedImages}
                          >
                            {sections.map((s) => (
                              <SectionColumn
                                key={s.id}
                                section={s}
                                photoColumns={photoColumnCount(
                                  data.settings[photoColumnKey(s.id, !!focus)],
                                )}
                                onPhotoColumnsChange={(value) => {
                                  canvas.stopMotion();
                                  persist(
                                    { [photoColumnKey(s.id, !!focus)]: value },
                                    [],
                                    true,
                                  );
                                }}
                                colourOpen={
                                  colourSection === s.id && page === "portraits"
                                }
                                onColourOpen={() => setColourSection(s.id)}
                                onColourClose={() =>
                                  setColourSection((current) =>
                                    current === s.id ? null : current,
                                  )
                                }
                                onColourChange={(color) =>
                                  persist(
                                    {},
                                    sections.map((section) =>
                                      section.id === s.id
                                        ? { ...section, color }
                                        : section,
                                    ),
                                    true,
                                  )
                                }
                                size={PORTRAIT_ZOOM_BASE}
                                baseWidth={galleryLayout.baseWidth}
                                canvasSectionLeft={
                                  galleryLayout.tracks.find(
                                    (track) => track.id === s.id,
                                  )?.left ?? 0
                                }
                                canvas={true}
                                canvasTop={canvasViewport.top}
                                canvasLeft={canvasViewport.left}
                                canvasWidth={canvasViewport.width / canvasScale}
                                canvasHeight={
                                  canvasViewport.height / canvasScale
                                }
                                canvasScale={canvasScale}
                                resetViewToken={resetViewToken}
                                onStatus={updateStatus}
                                portraits={filtered.filter(
                                  (p) => p.sectionId === s.id,
                                )}
                                totalCount={
                                  portraits.filter((p) => p.sectionId === s.id)
                                    .length
                                }
                                hidden={!!focus && focus !== s.id}
                                viewMode={focus ? "focus" : "overview"}
                                onFocus={() => setFocus(s.id)}
                                selectedId={selected}
                                profile={profileActivation}
                                onSelect={setSelected}
                                reorderEnabled={
                                  !query.trim() &&
                                  !zoomTool &&
                                  !workspace.busy &&
                                  !filtersActive(workspace.filters)
                                }
                                onMove={(id, section, before) => {
                                  void act(() =>
                                    catalogue.move(id, section, before),
                                  );
                                }}
                                onMoveMany={(ids, sectionId, beforeId) => {
                                  void workspace.run({
                                    kind: "move",
                                    ids,
                                    sectionId,
                                    beforeId,
                                  });
                                }}
                                onMenu={openPortraitMenu}
                                onOpen={(p) => {
                                  void folder.open(p);
                                }}
                                showFolder={showFolder}
                                onAdd={() => add(s.id)}
                                onImportImages={() => void pickImages(s.id)}
                                onSectionMenu={() => setSectionMenu(s)}
                                query={
                                  query ||
                                  (filtersActive(workspace.filters)
                                    ? "active filters"
                                    : "")
                                }
                              />
                            ))}
                          </PortraitCanvas>
                          <footer className="footer">
                            <span>
                              {portraits.length} portraits · {sections.length}{" "}
                              sections
                              {query &&
                                ` · ${filtered.filter((p) => !focus || p.sectionId === focus).length} matches${focus ? ` in ${sections.find((s) => s.id === focus)?.name}` : ""}`}
                            </span>
                            {installation.enabled ||
                            naming.enabled ||
                            linking.enabled ? (
                              <span
                                className="photo-install-hint"
                                role="status"
                                title={
                                  linking.enabled
                                    ? linking.status
                                    : naming.enabled
                                      ? naming.status
                                      : installation.status
                                }
                              >
                                {linking.enabled
                                  ? linking.status
                                  : naming.enabled
                                    ? naming.status
                                    : installation.status}
                              </span>
                            ) : null}
                          </footer>
                        </div>
                        {page === "power" && (
                          <PowerPage
                            key={studio.tab + (studio.roomId ?? "")}
                            initialTab={studio.tab}
                            roomId={studio.roomId}
                            sections={sections}
                            tags={tagData.tags}
                            workspace={workspace.data}
                            onBack={() => navigate("portraits")}
                            onProfile={setProfileId}
                            onReview={(people, projectId) =>
                              openReview(people[0]?.id, people, projectId)
                            }
                          />
                        )}
                        {commandsOpen && (
                          <CommandPalette
                            people={portraits}
                            tags={tagData.tags}
                            onClose={() => setCommandsOpen(false)}
                            onPortrait={setProfileId}
                            onTag={openTag}
                            onStudio={(tab, roomId) => {
                              setStudio({ tab, roomId });
                              navigate("power");
                            }}
                            onRoom={() => navigate("room")}
                            onReset={() => {
                              navigate("portraits");
                              resetView();
                            }}
                            onTools={() => showTools("links")}
                          />
                        )}
                        {page === "tools" && (
                          <WorkspacePage
                            tab={workspace.tab}
                            onTab={workspace.setTab}
                            people={portraits}
                            sections={sections}
                            tags={tagData.tags}
                            filters={workspace.filters}
                            onFilters={workspace.setFilters}
                            query={query}
                            onQuery={setQuery}
                            matchCount={filtered.length}
                            getView={workspace.getView}
                            onApplyView={workspace.apply}
                            onBack={() => navigate("portraits")}
                            onRefresh={reload}
                          />
                        )}
                        {workspace.selection.overlay}
                        <SelectionActions
                          sections={sections}
                          people={portraits}
                          active={page === "portraits" || page === "tags"}
                        />
                        {editing !== undefined && (
                          <PortraitDialog
                            portrait={editing}
                            sectionId={addSection}
                            sections={sections}
                            onClose={() => setEditing(undefined)}
                            onSaved={reload}
                            tags={tagData.tags}
                          />
                        )}{" "}
                        {imageImport && (
                          <ImageImportDialog
                            sources={imageImport.sources}
                            sectionId={imageImport.sectionId}
                            portrait={imageImport.portrait}
                            sections={sections}
                            onClose={() => setImageImport(null)}
                            onSaved={reload}
                          />
                        )}
                        {profilePortrait && (
                          <PortraitProfile
                            key={profilePortrait.id}
                            portrait={profilePortrait}
                            section={sections.find(
                              (section) =>
                                section.id === profilePortrait.sectionId,
                            )}
                            tags={tagData.tags.filter((tag) =>
                              profilePortrait.tagIds?.includes(tag.id),
                            )}
                            presets={tagData.presets}
                            availableTags={tagData.tags}
                            onSaved={reload}
                            onReview={() => openReview(profilePortrait.id)}
                            onClose={() => setProfileId(null)}
                            onTag={(id) => {
                              setProfileId(null);
                              openTag(id);
                            }}
                          />
                        )}
                        {menu && (
                          <PortraitActionsMenu
                            portrait={menu}
                            position={menuPosition}
                            busy={workspace.busy}
                            folder={folder}
                            onClose={() => setMenu(null)}
                            onTag={setTagging}
                            onDelete={setDeleting}
                          />
                        )}{" "}
                        {viewMenu.position && (
                          <ActionsMenu
                            name="View"
                            actions={[]}
                            position={viewMenu.position}
                            onClose={viewMenu.close}
                          />
                        )}
                        {sectionMenu && (
                          <ActionsMenu
                            name={sectionMenu.name}
                            onClose={() => setSectionMenu(null)}
                            actions={[
                              {
                                label: "Rename category",
                                run: () => setRenamingCategory(sectionMenu),
                              },
                              {
                                label: "Delete category",
                                danger: true,
                                disabled: laptop || sections.length <= 1,
                                run: () => setDeletingCategory(sectionMenu),
                              },
                              {
                                label: "Add Portrait",
                                run: () => add(sectionMenu.id),
                              },
                              {
                                label: "Import JPGs or PNGs…",
                                run: () => void pickImages(sectionMenu.id),
                              },
                              {
                                label:
                                  focus === sectionMenu.id
                                    ? "Show all sections"
                                    : `Focus ${sectionMenu.name}`,
                                disabled: laptop,
                                run: () =>
                                  setFocus(
                                    focus === sectionMenu.id
                                      ? null
                                      : sectionMenu.id,
                                  ),
                              },
                              {
                                label: "Section settings",
                                disabled: laptop,
                                run: () => setSettings(true),
                              },
                              {
                                label: "Change column colour",
                                run: () => setColourSection(sectionMenu.id),
                              },
                            ]}
                          />
                        )}
                        {renamingCategory && (
                          <RenameCategoryDialog
                            key={renamingCategory.id}
                            name={renamingCategory.name}
                            onClose={() => setRenamingCategory(null)}
                            onSave={async (name) => {
                              await flushSettings();
                              await catalogue.settings(
                                {},
                                sections.map((section) =>
                                  section.id === renamingCategory.id
                                    ? { ...section, name }
                                    : section,
                                ),
                              );
                              await reload();
                            }}
                          />
                        )}
                        {deletingCategory && (
                          <DeleteCategoryDialog
                            key={deletingCategory.id}
                            section={deletingCategory}
                            sections={sections}
                            count={
                              portraits.filter(
                                (portrait) =>
                                  portrait.sectionId === deletingCategory.id,
                              ).length
                            }
                            onClose={() => setDeletingCategory(null)}
                            onDelete={async (destination) => {
                              await flushSettings();
                              await catalogue.deleteSection(
                                deletingCategory.id,
                                destination,
                                portraits.filter(
                                  (portrait) =>
                                    portrait.sectionId === deletingCategory.id,
                                ).length,
                              );
                              setColourSection(null);
                              resetView();
                              await reload();
                            }}
                          />
                        )}
                        {adjusting && (
                          <ThumbnailAdjuster
                            portraitId={adjusting.id}
                            onClose={() => setAdjusting(null)}
                            onDone={async (draft) => {
                              await commitCrop(draft, { id: adjusting.id });
                              await reload();
                            }}
                          />
                        )}
                        {deleting && (
                          <DeleteDialog
                            name={deleting.displayName}
                            onClose={() => setDeleting(null)}
                            onDelete={() =>
                              act(() => catalogue.delete(deleting.id))
                            }
                          />
                        )}
                        {tagging && (
                          <TagAssignment
                            portraitIds={[tagging.id]}
                            initial={
                              data.portraits.find((p) => p.id === tagging.id)
                                ?.tagIds ?? []
                            }
                            tags={tagData.tags}
                            onClose={() => setTagging(null)}
                            onSaved={reload}
                          />
                        )}
                        <RoomPage
                          onSmartRoom={(roomId) => {
                            setStudio({ tab: "smart", roomId });
                            navigate("power");
                          }}
                          data={tagData}
                          hidden={page !== "room"}
                          onOpen={openTag}
                          onPortraits={() => navigate("portraits")}
                          onTags={openTagsHub}
                          onCustomise={() => navigate("customise")}
                        />
                        {page === "tags" &&
                          (activeTag ? (
                            <TagPage
                              onPeopleView={rememberReviewScope}
                              onReview={() => openReview()}
                              restored={workspace.restoredTag}
                              key={activeTag.id}
                              view={
                                tagViews(data.settings.tag_view_preferences)[
                                  activeTag.id
                                ] ?? {}
                              }
                              onView={(view) =>
                                persist(
                                  {
                                    tag_view_preferences: {
                                      ...tagViews(
                                        data.settings.tag_view_preferences,
                                      ),
                                      [activeTag.id]: view,
                                    },
                                  },
                                  [],
                                  true,
                                )
                              }
                              editingModes={
                                <EditingModeToggles
                                  installation={installation}
                                  naming={naming}
                                  linking={linking}
                                />
                              }
                              status={
                                notice ||
                                (linking.enabled
                                  ? linking.status
                                  : naming.enabled
                                    ? naming.status
                                    : installation.enabled
                                      ? installation.status
                                      : "")
                              }
                              tag={activeTag}
                              data={tagData}
                              people={portraits}
                              sections={sections}
                              selectedId={selected}
                              backLabel={
                                tagOrigin === "room"
                                  ? "← Back to Room"
                                  : "← Tags"
                              }
                              onBack={() => {
                                setTagPageId(null);
                                if (tagOrigin === "room") navigate("room");
                              }}
                              onRoom={
                                tagOrigin === "room"
                                  ? undefined
                                  : () => navigate("room")
                              }
                              onSaved={reload}
                              onDeleteAll={() =>
                                reviewDeleteAll(
                                  { kind: "collection", id: activeTag.id },
                                  activeTag.name,
                                )
                              }
                              cardProps={{
                                profile: profileActivation,
                                onStatus: updateStatus,
                                onSelect: setSelected,
                                onMenu: openPortraitMenu,
                                onOpen: (p) => {
                                  void folder.open(p);
                                },
                                showFolder: true,
                              }}
                            />
                          ) : (
                            <TagsHub
                              sections={sections}
                              sort={String(
                                data.settings.tags_hub_sort || "manual",
                              )}
                              onSort={(sort) =>
                                persist({ tags_hub_sort: sort })
                              }
                              data={tagData}
                              people={portraits}
                              onOpen={(id) => {
                                setTagOrigin("tags");
                                openTag(id);
                              }}
                              onBack={() => navigate("portraits")}
                              onCustomise={() => navigate("customise")}
                              onRoom={() => navigate("room")}
                              onSaved={reload}
                              visibility={tagVisibility}
                              onVisibility={(tag_chip_visibility) =>
                                persist({ tag_chip_visibility })
                              }
                            />
                          ))}
                        {boardsVisited && (
                          <BoardsPage
                            installation={installation}
                            naming={naming}
                            linking={linking}
                            photoRevision={boardPhotoRevision}
                            hidden={page !== "boards"}
                            name={String(data.settings.boards_name || "Boards")}
                            savedSort={data.settings.boards_sort}
                            onBack={() => navigate("portraits")}
                            onCustomise={() => navigate("customise")}
                            onSettingsSaved={reload}
                          />
                        )}
                        {page === "customise" && (
                          <CustomisePage
                            sections={sections}
                            settings={data.settings}
                            boardsName={String(
                              data.settings.boards_name || "Boards",
                            )}
                            onNavigate={(next) =>
                              next === "tags" ? openTagsHub() : navigate(next)
                            }
                            onSettings={() => {
                              void flushSettings()
                                .then(() => setSettings(true))
                                // The writer has already reported the retained edit.
                                .catch(() => undefined);
                            }}
                            onChange={persist}
                            onFlush={flushSettingsInBackground}
                          />
                        )}
                        {page === "backups" && (
                          <BackupPage
                            laptop={laptop}
                            beforeTransfer={async () => {
                              await flushWorkspaceTasks();
                              await flushSettings();
                            }}
                            settings={data.settings}
                            onNavigate={(next) => navigate(next)}
                            onChange={persist}
                            onRestored={async () => {
                              await reload();
                              if (laptop) resetView();
                            }}
                            onNotice={setNotice}
                          />
                        )}
                        {directorOpen && (
                          <DirectorDesk
                            onRefresh={reload}
                            people={portraits}
                            onClose={() => {
                              setDirectorOpen(false);
                              void reload().catch((e) => setNotice(String(e)));
                            }}
                            onPortrait={setProfileId}
                            onFolder={(person) => {
                              void folder.open(person);
                            }}
                          />
                        )}
                        {keepNotes && (
                          <NotesBoard
                            projectName="Local notes"
                            onBusy={() => undefined}
                            onClose={() => setKeepNotes(false)}
                          />
                        )}
                        {page === "feedback" && (
                          <FeedbackPage
                            onBack={() => navigate("portraits")}
                            onBackups={() => navigate("backups")}
                          />
                        )}
                        {deleteReview && (
                          <DeleteAllDialog
                            review={deleteReview}
                            beforeDelete={flushSettings}
                            onClose={() => setDeleteReview(null)}
                            onDeleted={async (result) => {
                              setSelected(null);
                              setProfileId(null);
                              resetView();
                              setNotice(
                                `${result.deletedCount} portraits deleted from “${deleteReview.name}” and kept in Recently Deleted for 30 days. A recovery backup is available in Backup.`,
                              );
                              await reload();
                            }}
                          />
                        )}
                        {settings && (
                          <SettingsDialog
                            sections={sections}
                            showFolder={showFolder}
                            onClose={() => setSettings(false)}
                            onSaved={reload}
                            onCustomise={() => {
                              setSettings(false);
                              navigate("customise");
                            }}
                          />
                        )}
                        {review && (
                          <PortraitReview
                            people={reviewSelection(portraits, review.ids)}
                            initialId={review.initialId}
                            projectId={review.projectId}
                            tags={tagData.tags}
                            fullscreen={zenMode}
                            onFullscreen={reviewFullscreen}
                            onClose={async () => {
                              if (review.wasZen !== zenModeRef.current)
                                await reviewFullscreen(review.wasZen);
                              setReview(null);
                              await new Promise<void>((resolve) =>
                                requestAnimationFrame(() =>
                                  requestAnimationFrame(() => resolve()),
                                ),
                              );
                              const gallery = canvas.galleryRef.current;
                              if (page === "portraits" && gallery) {
                                gallery.scrollLeft = review.scroll.left;
                                gallery.scrollTop = review.scroll.top;
                                canvas.onScroll();
                              }
                            }}
                          />
                        )}
                        {notice && (
                          <div
                            className="toast"
                            role="status"
                            onClick={() => setNotice("")}
                          >
                            {notice}
                          </div>
                        )}
                      </div>
                    </div>
                  </TagContext.Provider>
                </FitScreenContext.Provider>
              </NameEditingContext.Provider>
            </SelectionContext.Provider>
          </WorkspaceContext.Provider>
        </UiThemeContext.Provider>
      </PortraitDragProvider>
    </PowerContext.Provider>
  );
}
