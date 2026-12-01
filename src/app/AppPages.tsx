import { useState } from "react";
import { Notifications } from "../components/Notifications";
import { BackupPage } from "../features/backups/BackupPage";
import { BoardsPage } from "../features/boards/BoardsPage";
import { CustomisePage } from "../features/customise/CustomisePage";
import { NotesBoard } from "../features/keep-notes/NotesBoard";
import { EditingModeToggles } from "../features/name-editing/EditingModeToggles";
import { PowerPage } from "../features/power/PowerPage";
import { RoomPage } from "../features/tags/RoomPage";
import { TagPage } from "../features/tags/TagPage";
import { TagsHub } from "../features/tags/TagsHub";
import { tagViews } from "../features/tags/viewPreferences";
import { SelectionActions } from "../features/workspace/SelectionActions";
import { WorkspacePage } from "../features/workspace/WorkspacePage";
import { flushWorkspaceTasks } from "../features/workspace/pending";

import { CataloguePage, ModelPageTabs } from "./CataloguePage";
import { ThemePageEditor } from "../features/theme-pages/ThemePageEditor";
import { ThemePageView } from "../features/theme-pages/ThemePageView";
import { DialogHost } from "./DialogHost";
import type { AppModel } from "./useAppModel";
export function AppPages({ model }: { model: AppModel }) {
  const [collectionFolder, setCollectionFolder] = useState("all");
  const {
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
    filtered,
  } = model;
  return (
    <>
      <CataloguePage model={model} />
      {page === "portraits" && model.activeThemePage && (
        <ThemePageView
          key={model.activeThemePage.id}
          page={model.activeThemePage}
          tags={tagData}
          people={data.portraits}
          sections={data.sections}
          pages={model.currentCatalogue.pages}
          tabs={<ModelPageTabs model={model} />}
          selectedId={selected}
          onBack={model.closeThemePage}
          onSettings={() =>
            model.setThemeEditor({ page: model.activeThemePage })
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
      )}
      {model.themeEditor && (
        <ThemePageEditor
          key={model.themeEditor.page?.id ?? "new"}
          page={model.themeEditor.page}
          tags={tagData.tags}
          presets={tagData.presets}
          onSave={model.saveThemePage}
          onDelete={model.deleteThemePage}
          onClose={() => model.setThemeEditor(null)}
        />
      )}
      {page === "power" && (
        <PowerPage
          key={searchTarget?.request ?? studio.tab + (studio.roomId ?? "")}
          initialTab={
            searchTarget?.page === "power" ? searchTarget.tab : studio.tab
          }
          roomId={
            searchTarget?.page === "power" ? searchTarget.id : studio.roomId
          }
          onBoard={(id) => model.openSearchRecord({ page: "boards", id })}
          initialMemberId={
            searchTarget?.page === "power" ? searchTarget.memberId : undefined
          }
          sections={data.sections}
          tags={tagData.tags}
          workspace={workspace.data}
          onBack={() => navigate("portraits")}
          onProfile={setProfileId}
        />
      )}
      <DialogHost model={model} slot="commands" />
      {page === "tools" && (
        <WorkspacePage
          tab={workspace.tab}
          onTab={workspace.setTab}
          people={data.portraits}
          sections={data.sections}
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
        onOpenProject={
          laptop
            ? undefined
            : (id) =>
                model.openSearchRecord({ page: "power", tab: "projects", id })
        }
        sections={
          page === "portraits" && !model.activeThemePage
            ? sections
            : data.sections
        }
        people={
          page === "portraits" && !model.activeThemePage
            ? model.portraits
            : data.portraits
        }
        active={page === "portraits" || page === "tags"}
      />
      <DialogHost model={model} slot="portraits" />
      <RoomPage
        onSmartRoom={(roomId) => openStudio("smart", roomId)}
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
            restored={workspace.restoredTag}
            key={activeTag.id}
            view={
              tagViews(data.settings.tag_view_preferences)[activeTag.id] ?? {}
            }
            onView={(view) =>
              persist(
                {
                  tag_view_preferences: {
                    ...tagViews(data.settings.tag_view_preferences),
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
            people={data.portraits}
            sections={data.sections}
            selectedId={selected}
            backLabel={
              tagOrigin === "room" ? "← Back to Room" : "← Collections"
            }
            onBack={() => {
              setTagPageId(null);
              if (tagOrigin === "room") navigate("room");
            }}
            onRoom={tagOrigin === "room" ? undefined : () => navigate("room")}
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
            folderScope={collectionFolder}
            onFolderScope={setCollectionFolder}
            sections={data.sections}
            sort={String(data.settings.tags_hub_sort || "manual")}
            onSort={(sort) => persist({ tags_hub_sort: sort })}
            data={tagData}
            people={data.portraits}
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
          searchTarget={
            searchTarget?.page === "boards" ? searchTarget : undefined
          }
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
          boardsName={String(data.settings.boards_name || "Boards")}
          onNavigate={(next) =>
            next === "tags" ? openTagsHub() : navigate(next)
          }
          onSettings={openSettings}
          onChange={persist}
          onFlush={flushSettingsInBackground}
        />
      )}
      {page === "backups" && (
        <BackupPage
          laptop={laptop}
          beforeTransfer={async () => {
            // Native backup/restore checks cover this transfer barrier ordering.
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
      {keepNotes && (
        <NotesBoard
          key={searchTarget?.request}
          initialId={
            searchTarget?.page === "notes" ? searchTarget.id : undefined
          }
          projectName="Local notes"
          onBusy={() => undefined}
          onClose={() => setKeepNotes(false)}
        />
      )}
      <DialogHost model={model} slot="closing" />
      <Notifications />
    </>
  );
}
