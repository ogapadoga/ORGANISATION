import { useState } from "react";
import { Icon } from "../components/Icon";
import { SectionColumn } from "../components/SectionColumn";
import { Toolbar } from "../components/Toolbar";
import { navigatorWidth } from "../features/navigator/geometry";
import { MomentumPanel } from "../features/portrait-size/MomentumPanel";
import { PortraitCanvas } from "../features/portrait-size/PortraitCanvas";
import { filtersActive } from "../features/workspace/filters";
import { catalogue } from "../services/catalogue";
import { photoColumnCount, photoColumnKey } from "../state/columnPreferences";
import { PORTRAIT_ZOOM_BASE } from "../state/gridLayout";
import { COLLAPSED_RAIL_WIDTH } from "./useAppActions";
import { useWindowWidth } from "./useWindowWidth";

import type { AppModel } from "./useAppModel";

export function CataloguePage({ model }: { model: AppModel }) {
  const {
    setCommandsOpen,
    setKeepNotes,
    setDirectorOpen,
    setEditingMode,
    zoomTool,
    setZoomTool,
    momentumOpen,
    setMomentumOpen,
    closeMomentum,
    toggleZoomTool,
    data,
    act,
    persist,
    updateStatus,
    flushSettingsInBackground,
    laptop,
    page,
    navigate,
    openTagsHub,
    focus,
    theme,
    query,
    setQuery,
    selected,
    setSelected,
    openPortraitMenu,
    setSectionMenu,
    colourSection,
    setColourSection,
    pickImages,
    droppedImages,
    folder,
    installation,
    naming,
    linking,
    momentum,
    canvas,
    canvasViewport,
    canvasScale,
    resetViewToken,
    resetView,
    workspace,
    showTools,
    changeMomentum,
    profileActivation,
    zenMode,
    changeZenMode,
    openSettings,
    openStudio,
    toggleTheme,
    sidebar,
    deleteAllInFocus,
    sections,
    portraits,
    sideWidth,
    sidebarCollapsed,
    showFolder,
    galleryLayout,
    setFocus,
    add,
    filtered,
    reviewPeople,
    openReview,
  } = model;
  const windowWidth = useWindowWidth();
  const [navigatorExpanded, setNavigatorExpanded] = useState<boolean | null>(
    null,
  );
  const navigatorVisible =
    (navigatorExpanded ?? windowWidth >= 1400) &&
    data.settings.navigator_visible !== false;
  const toggleNavigator = () => {
    setNavigatorExpanded(!navigatorVisible);
    persist({ navigator_visible: !navigatorVisible });
  };
  return (
    <div
      className={`app editorial-gallery${zenMode ? " zen-mode" : ""}${sidebarCollapsed ? " sidebar-collapsed" : ""}`}
      style={
        {
          "--sidebar-width": `${sidebarCollapsed ? COLLAPSED_RAIL_WIDTH : sideWidth}px`,
        } as import("react").CSSProperties
      }
      hidden={page !== "portraits"}
    >
      <Toolbar
        onAdd={() => add(focus ?? sections[0].id)}
        matchCount={
          filtered.filter((p) => !focus || p.sectionId === focus).length
        }
        laptop={laptop}
        sidebar={sidebar}
        onStudio={() => openStudio()}
        onCommands={() => setCommandsOpen(true)}
        onReview={() => openReview()}
        reviewDisabled={!reviewPeople.length}
        navigatorVisible={navigatorVisible}
        onNavigator={toggleNavigator}
        theme={theme}
        onThemeChange={toggleTheme}
        workspace={{
          history: workspace.data.history,
          busy: workspace.busy,
          selected: workspace.selection.controller.ids.size,
          selecting: workspace.selection.controller.enabled,
          filtered: filtersActive(workspace.filters),
          onTools: showTools,
          onUndo: () => void workspace.run({ kind: "undo" }),
          onRedo: () => void workspace.run({ kind: "redo" }),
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
        onSettings={openSettings}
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
        onImportImages={() => void pickImages(focus ?? sections[0].id)}
        onDeleteAll={deleteAllInFocus}
        deleteAllDisabled={
          !focus || !portraits.some((portrait) => portrait.sectionId === focus)
        }
        onZen={() => void changeZenMode(true)}
        onResetView={resetView}
        zoomTool={zoomTool}
        onZoomTool={toggleZoomTool}
        momentumOpen={momentumOpen}
        onMomentum={() => setMomentumOpen((open) => !open)}
        boardsName={String(data.settings.boards_name || "Boards")}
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
              !portraits.some((portrait) => portrait.sectionId === focus)
            }
            onClick={deleteAllInFocus}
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
          visible: navigatorVisible,
          width: navigatorWidth(data.settings.navigator_width),
          sections: galleryLayout.tracks.map((track) => ({
            ...sections.find((s) => s.id === track.id)!,
            left: track.left,
            width: track.width,
          })),
          onClose: () => persist({ navigator_visible: false }),
          onWidth: (width) => persist({ navigator_width: width }, [], true),
          onFlush: flushSettingsInBackground,
        }}
        controller={canvas}
        focused={!!focus}
        zoomTool={zoomTool}
        sectionCount={sections.length}
        sectionWidths={galleryLayout.tracks.map((track) => track.width)}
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
              persist({ [photoColumnKey(s.id, !!focus)]: value }, [], true);
            }}
            colourOpen={colourSection === s.id && page === "portraits"}
            onColourOpen={() => setColourSection(s.id)}
            onColourClose={() =>
              setColourSection((current) => (current === s.id ? null : current))
            }
            onColourChange={(color) =>
              persist(
                {},
                sections.map((section) =>
                  section.id === s.id ? { ...section, color } : section,
                ),
                true,
              )
            }
            size={PORTRAIT_ZOOM_BASE}
            baseWidth={galleryLayout.baseWidth}
            canvasSectionLeft={
              galleryLayout.tracks.find((track) => track.id === s.id)?.left ?? 0
            }
            canvas={true}
            canvasTop={canvasViewport.top}
            canvasLeft={canvasViewport.left}
            canvasWidth={canvasViewport.width / canvasScale}
            canvasHeight={canvasViewport.height / canvasScale}
            canvasScale={canvasScale}
            resetViewToken={resetViewToken}
            onStatus={updateStatus}
            portraits={filtered.filter((p) => p.sectionId === s.id)}
            totalCount={portraits.filter((p) => p.sectionId === s.id).length}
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
              void act(() => catalogue.move(id, section, before));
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
              (filtersActive(workspace.filters) ? "active filters" : "")
            }
          />
        ))}
      </PortraitCanvas>
      {!navigatorVisible && (
        <button
          className="navigator-launch"
          aria-label="Open Navigator"
          title="Open Navigator"
          onClick={toggleNavigator}
        >
          <Icon name="navigator" size={18} />
          Navigator
        </button>
      )}
      <footer className="footer">
        {installation.enabled || naming.enabled || linking.enabled ? (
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
  );
}
