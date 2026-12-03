import { reportError } from "../state/notifications";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAppNavigation } from "../app/useAppNavigation";
import { useImageImport } from "../app/useImageImport";
import { useViewMenu } from "../app/useViewMenu";
import { type MenuPosition } from "../components/ActionsMenu";
import { useAutomaticBackup } from "../features/backups/useAutomaticBackup";
import { interfaceTheme, useUiTheme } from "../features/customise/uiTheme";
import { useFolderLinking } from "../features/folder-linking/useFolderLinking";
import { useNameEditing } from "../features/name-editing/useNameEditing";
import type { PhotoTarget } from "../features/photo-installation/service";
import { usePhotoInstallation } from "../features/photo-installation/usePhotoInstallation";
import {
  momentumPreferences,
  momentumSettings,
  type MomentumPreferences,
} from "../features/portrait-size/momentumPreferences";
import { usePortraitCanvas } from "../features/portrait-size/usePortraitCanvas";
import { clampPortraitSize } from "../features/portrait-size/wheelSize";
import { type PowerTab } from "../features/power/PowerPage";
import { usePower } from "../features/power/usePower";
import { useProfileActivation } from "../features/profile/useProfileActivation";
import { emptyTags, type ChipVisibility } from "../features/tags/types";
import type { ToolTab } from "../features/workspace/types";
import { useWorkspace } from "../features/workspace/useWorkspace";
import { useZenMode } from "../features/zen/useZenMode";
import { photoColumnCount, photoColumnKey } from "../state/columnPreferences";
import { galleryCanvasLayout } from "../state/galleryCanvasLayout";
import { galleryDisplay, wallFillsWidth } from "../state/gridLayout";
import { pageCatalogue } from "../state/cataloguePages";
import { catalogue, type NewCatalogueColumn } from "../services/catalogue";
import { useCatalogue } from "../state/useCatalogue";
import { useFolderActions } from "../state/useFolderActions";
import type { Portrait, Section } from "../types/domain";
import { useAppActions } from "./useAppActions";
import { useAppDialogs } from "./useAppDialogs";
import { useWindowWidth } from "./useWindowWidth";
import {
  themePagesApi,
  type ThemePage,
  type ThemePageInput,
} from "../features/theme-pages/types";
import { claimInitialFrame } from "../features/portrait-size/initialFrame";

export function useAppModel() {
  const {
    tagging,
    setTagging,
    profileId,
    setProfileId,
    editing,
    setEditing,
    settings,
    setSettings,
    adjusting,
    setAdjusting,
    deletingCategory,
    setDeletingCategory,
    renamingCategory,
    setRenamingCategory,
    deleting,
    setDeleting,
    deleteReview,
    setDeleteReview,
    commandsOpen,
    setCommandsOpen,
  } = useAppDialogs();
  const windowWidth = useWindowWidth();

  const [editingMode, setEditingMode] = useState<
    "photo" | "names" | "folders" | null
  >(null);
  const [zoomTool, setZoomTool] = useState(false);
  // Theme Pages are tag filters shown instead of the catalogue canvas.
  const [themePageId, setThemePageId] = useState<string | null>(null);
  const [themeEditor, setThemeEditor] = useState<{
    page: ThemePage | null;
  } | null>(null);
  const [momentumOpen, setMomentumOpen] = useState(false);
  const closeMomentum = useCallback(() => {
    setMomentumOpen(false);
    requestAnimationFrame(() =>
      Array.from(
        document.querySelectorAll<HTMLElement>(
          'button[aria-label="Momentum Pan"], .catalogue-toolbar .v2-tool-menu summary',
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
    void flushSettings().catch(() => {
      /* SettingsWriter reports failures and retains pending edits. */
    });
  }, [flushSettings]);
  const currentCatalogue = useMemo(() => data && pageCatalogue(data), [data]);
  const laptop = data?.edition === "laptop";
  const {
    page,
    boardsVisited,
    searchTarget,
    openSearchRecord,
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
  const keepNotes = page === "notes";
  const setKeepNotes = (open: boolean) =>
    navigate(open ? "notes" : "portraits");
  const focus =
    !laptop &&
    data?.settings.last_view_mode === "focus" &&
    currentCatalogue?.sections.some(
      (section) => section.id === data.settings.last_focused_section_id,
    )
      ? String(data.settings.last_focused_section_id)
      : null;
  const power = usePower(data, reload);
  const [studio, setStudio] = useState<{ tab: PowerTab; roomId?: string }>({
    tab: "projects",
  });

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === "k" &&
        !event.altKey
      ) {
        if (laptop) return;
        if (document.querySelector("dialog[open]")) return;
        event.preventDefault();
        setCommandsOpen(true);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [laptop]);
  const theme = interfaceTheme(data?.settings ?? {});
  useUiTheme(theme, reportError);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);

  const [addSection, setAddSection] = useState("blush");

  const [menu, setMenu] = useState<Portrait | null>(null);
  const [menuPosition, setMenuPosition] = useState<MenuPosition>();
  const openPortraitMenu = useCallback(
    (portrait: Portrait, position?: MenuPosition) => {
      setMenu(portrait);
      setMenuPosition(position);
    },
    [],
  );

  const [sectionMenu, setSectionMenu] = useState<Section | null>(null);
  const viewMenu = useViewMenu(() => profileActivation?.cancel());

  const [colourSection, setColourSection] = useState<string | null>(null);

  const {
    request: imageImport,
    setRequest: setImageImport,
    pick: pickImages,
    drop: droppedImages,
  } = useImageImport({ catalogue: currentCatalogue, focus, notify: setNotice });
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
    !!data && !keepNotes && ["portraits", "boards", "tags"].includes(page),
    photoInstalled,
    setNotice,
    editingMode === "photo",
    togglePhotos,
  );
  const naming = useNameEditing(
    !!data && !keepNotes && ["portraits", "boards", "tags"].includes(page),
    editingMode === "names",
    toggleNames,
    photoInstalled,
    setNotice,
  );
  const linking = useFolderLinking(
    !!data && !keepNotes && ["portraits", "boards", "tags"].includes(page),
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
    active: page === "portraits" && !!data && !keepNotes,
    size: currentSize,
    momentum,
    zoomTool,
    onSizeChange: changeCanvasSize,
    onExitZoomTool: exitZoomTool,
    onSaveError: reportError,
    flushSettings,
  });
  const {
    viewport: canvasViewport,
    scale: canvasScale,
    resetViewToken,
    resetView,
    fitOnScreen,
  } = canvas;
  const initiallyFramed = useRef(false);
  useEffect(() => {
    if (!data || initiallyFramed.current) return;
    let second = 0;
    const frame = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        initiallyFramed.current = true;
        if (
          canvas.galleryRef.current?.clientWidth &&
          claimInitialFrame(window.localStorage, currentSize)
        )
          resetView();
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(second);
    };
  }, [!!data, resetView, currentSize]);
  const workspace = useWorkspace({
    reviews: power.data.portrait_reviews,
    catalogue: page === "portraits" ? currentCatalogue : data,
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
  const { enabled: zenMode, change: changeZenMode } = useZenMode({
    page,
    editingMode,
    colourSection,
    zoomTool,
    exitZoomTool,
    momentumOpen,
    closeMomentum,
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
  const {
    openSettings,
    openStudio,
    toggleTheme,
    sidebar,
    deleteAllInFocus,
    reviewDeleteAll,
  } = useAppActions({
    data,
    theme,
    persist,
    flushSettings,
    setSettings,
    setStudio,
    navigate,
    canvas,
    profileActivation,
    setProfileId,
    setEditingMode,
    setZoomTool,
    setColourSection,
    setMomentumOpen,
    setDeleteReview,
    focus,
    windowWidth,
    flushSettingsInBackground,
  });
  useAutomaticBackup(data, flushSettings, setNotice);
  if (!data || !currentCatalogue)
    return { loading: true as const, error, reload, setNotice };
  const { sections, portraits } = currentCatalogue;
  function resetPageTools() {
    dismissPageTools();
    setQuery("");
    setSelected(null);
    workspace.selection.controller.setIds(new Set());
    workspace.selection.controller.setEnabled(false);
    setEditingMode(null);
    requestAnimationFrame(resetView);
  }
  const themePages = data.themePages ?? [];
  const activeThemePage =
    themePages.find((themePage) => themePage.id === themePageId) ?? null;
  function openThemePage(id: string) {
    dismissPageTools();
    setQuery("");
    setSelected(null);
    workspace.selection.controller.setIds(new Set());
    workspace.selection.controller.setEnabled(false);
    setEditingMode(null);
    setThemePageId(id);
  }
  function closeThemePage() {
    setThemePageId(null);
    requestAnimationFrame(resetView);
  }
  async function saveThemePage(input: ThemePageInput) {
    let savedId: string | null = null;
    const saved = await act(async () => {
      await flushSettings();
      savedId = await themePagesApi.save(input);
    });
    if (saved && savedId) openThemePage(savedId);
    return saved;
  }
  async function deleteThemePage(id: string) {
    const saved = await act(async () => {
      await flushSettings();
      await themePagesApi.delete(id);
    });
    if (saved) closeThemePage();
    return saved;
  }
  async function switchCataloguePage(id: string) {
    setThemePageId(null);
    await flushSettings();
    persist({
      active_catalogue_page: id,
      last_view_mode: "all",
      last_focused_section_id: null,
    });
    resetPageTools();
    await flushSettings();
  }
  async function createCataloguePage(
    name: string,
    columns: NewCatalogueColumn[],
  ) {
    const saved = await act(async () => {
      await flushSettings();
      await catalogue.createPage(name, columns);
    });
    if (saved) {
      setThemePageId(null);
      resetPageTools();
    }
    return saved;
  }
  async function renameCataloguePage(id: string, name: string) {
    return act(async () => {
      await flushSettings();
      await catalogue.renamePage(id, name);
    });
  }
  async function deleteCataloguePage(id: string) {
    const saved = await act(async () => {
      await flushSettings();
      await catalogue.deletePage(id);
    });
    if (saved) resetPageTools();
    return saved;
  }
  const activeCataloguePageId = currentCatalogue.active.id;
  async function addCatalogueColumn(column: NewCatalogueColumn) {
    const saved = await act(async () => {
      await flushSettings();
      await catalogue.createColumn(activeCataloguePageId, column);
    });
    if (saved) {
      setFocus(null);
      requestAnimationFrame(resetView);
    }
    return saved;
  }
  const sideWidth = sidebar.width;
  const sidebarCollapsed = data.settings.sidebar_collapsed === true;
  const profilePortrait = data.portraits.find((p) => p.id === profileId);
  const showFolder = data.settings.show_folder_action !== false;
  const catalogueDisplay = galleryDisplay(data.settings.catalogue_display);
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
    catalogueDisplay,
  );
  /** A filling wall is taller than the window, so its home view is 100% width. */
  function catalogueHomeView(display = catalogueDisplay) {
    if (wallFillsWidth(display, focus)) canvas.fitOnScreen();
    else resetView();
  }
  function toggleCatalogueDisplay() {
    const next = catalogueDisplay === "wall" ? "cards" : "wall";
    canvas.stopMotion();
    persist({ catalogue_display: next });
    // Row heights change with the display, so return to its home view.
    requestAnimationFrame(() => catalogueHomeView(next));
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
  return {
    loading: false as const,
    currentCatalogue,
    themePages,
    activeThemePage,
    openThemePage,
    closeThemePage,
    themeEditor,
    setThemeEditor,
    saveThemePage,
    deleteThemePage,
    switchCataloguePage,
    createCataloguePage,
    renameCataloguePage,
    deleteCataloguePage,
    addCatalogueColumn,
    setProfileId,
    keepNotes,
    setKeepNotes,
    boardPhotoRevision,
    data,
    notice,
    setNotice,
    reload,
    persist,
    updateStatus,
    flushSettings,
    flushSettingsInBackground,
    laptop,
    page,
    boardsVisited,
    setTagPageId,
    tagOrigin,
    setTagOrigin,
    navigate,
    openTag,
    openTagsHub,
    studio,
    searchTarget,
    openSearchRecord,
    query,
    setQuery,
    selected,
    setSelected,
    openPortraitMenu,
    folder,
    installation,
    naming,
    linking,
    resetView,
    workspace,
    profileActivation,
    tagData,
    tagVisibility,
    activeTag,
    openSettings,
    openStudio,
    reviewDeleteAll,
    sections,
    portraits,
    filtered,
    setTagging,
    setCommandsOpen,
    power,
    theme,
    viewMenu,
    fitOnScreen,
    showTools,
    zenMode,
    tagMap,
    toggleTheme,
    sidebar,
    sideWidth,
    sidebarCollapsed,
    setEditingMode,
    zoomTool,
    setZoomTool,
    momentumOpen,
    setMomentumOpen,
    closeMomentum,
    toggleZoomTool,
    act,
    focus,
    setSectionMenu,
    colourSection,
    setColourSection,
    pickImages,
    droppedImages,
    momentum,
    canvas,
    canvasViewport,
    canvasScale,
    resetViewToken,
    changeMomentum,
    changeZenMode,
    deleteAllInFocus,
    showFolder,
    galleryLayout,
    catalogueDisplay,
    toggleCatalogueDisplay,
    catalogueHomeView,
    setFocus,
    add,
    tagging,
    editing,
    setEditing,
    settings,
    setSettings,
    adjusting,
    setAdjusting,
    deletingCategory,
    setDeletingCategory,
    renamingCategory,
    setRenamingCategory,
    deleting,
    setDeleting,
    deleteReview,
    setDeleteReview,
    commandsOpen,
    addSection,
    menu,
    setMenu,
    menuPosition,
    sectionMenu,
    imageImport,
    setImageImport,
    profilePortrait,
  };
}
export type AppModel = Extract<
  ReturnType<typeof useAppModel>,
  { loading: false }
>;
