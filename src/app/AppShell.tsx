import { usePortraitFont } from "../features/customise/portraitFont";
import { ArchiveRail } from "../components/ArchiveRail";
import { appearanceStyle } from "../features/customise/appearance";
import { UiThemeContext } from "../features/customise/uiTheme";
import { NameEditingContext } from "../features/name-editing/useNameEditing";
import { PortraitDragProvider } from "../features/portrait-drag/PortraitDragContext";
import { FitScreenContext } from "../features/portrait-size/FitScreenContext";
import { PowerContext } from "../features/power/PowerContext";
import { TagContext } from "../features/tags/TagContext";
import { WorkspaceContext } from "../features/workspace/WorkspaceContext";
import { SelectionContext } from "../features/workspace/useSelection";
import { COLLAPSED_RAIL_WIDTH } from "./useAppActions";

import type { AppModel } from "./useAppModel";

export function AppShell({
  model,
  children,
}: {
  model: AppModel;
  children: import("react").ReactNode;
}) {
  const {
    setTagging,
    setCommandsOpen,
    setKeepNotes,
    setDirectorOpen,
    data,
    laptop,
    page,
    navigate,
    openTag,
    openTagsHub,
    power,
    theme,
    viewMenu,
    naming,
    fitOnScreen,
    workspace,
    showTools,
    zenMode,
    tagData,
    tagMap,
    tagVisibility,
    openSettings,
    openStudio,
    toggleTheme,
    sidebar,
    portraits,
    sideWidth,
    sidebarCollapsed,
  } = model;
  const portraitNameFont = usePortraitFont(data.settings.portrait_name_font);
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
                          "--portrait-name-font": portraitNameFont,
                          "--archive-rail-width": `${sidebarCollapsed ? COLLAPSED_RAIL_WIDTH : sideWidth}px`,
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
                        sidebar={sidebar}
                        onNavigate={navigate}
                        onTags={openTagsHub}
                        onStudio={() => openStudio()}
                        onNotes={() => setKeepNotes(true)}
                        onDirector={() => setDirectorOpen(true)}
                        onSettings={openSettings}
                        onCommands={() => setCommandsOpen(true)}
                        theme={theme}
                        onThemeChange={toggleTheme}
                      />
                      <div className="v2-workspace">{children}</div>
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
