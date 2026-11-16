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
import { useCatalogue } from "../state/useCatalogue";
import { useFolderActions } from "../state/useFolderActions";
import type { Portrait, Section } from "../types/domain";
import { useAppActions } from "./useAppActions";
import { useAppDialogs } from "./useAppDialogs";
import { useWindowWidth } from "./useWindowWidth";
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

  const [editingMode, setEditingMode] = useState<
    "photo" | "names" | "folders" | null
  >(null);
  const [zoomTool, setZoomTool] = useState(false);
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
  const keepNotes = page === "notes";
  const directorOpen = page === "director";
  const setKeepNotes = (open: boolean) =>
    navigate(open ? "notes" : "portraits");
  const setDirectorOpen = (open: boolean) =>
    navigate(open ? "director" : "portraits");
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
  if (!data) return { loading: true as const, error, reload, setNotice };
  const { sections, portraits } = data;
  const sideWidth = sidebar.width;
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

  return {
    loading: false as const,
    setProfileId,
    keepNotes,
    setKeepNotes,
    directorOpen,
    setDirectorOpen,
    rememberReviewScope,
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
    openReview,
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
    setFocus,
    add,
    reviewPeople,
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
    review,
    setReview,
    addSection,
    menu,
    setMenu,
    menuPosition,
    sectionMenu,
    imageImport,
    setImageImport,
    zenModeRef,
    reviewFullscreen,
    profilePortrait,
  };
}
export type AppModel = Extract<
  ReturnType<typeof useAppModel>,
  { loading: false }
>;
