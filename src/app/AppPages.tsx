import { BackupPage } from "../features/backups/BackupPage";
import { BoardsPage } from "../features/boards/BoardsPage";
import { CustomisePage } from "../features/customise/CustomisePage";
import { DirectorDesk } from "../features/director/DirectorDesk";
import { FeedbackPage } from "../features/feedback/FeedbackPage";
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

import { CataloguePage } from "./CataloguePage";
import { DialogHost } from "./DialogHost";
import type { AppModel } from "./useAppModel";
export function AppPages({ model }: { model: AppModel }) {
  const {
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
  } = model;
  return (
    <>
      <CataloguePage model={model} />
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
      <DialogHost model={model} slot="commands" />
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
            onPeopleView={rememberReviewScope}
            onReview={() => openReview()}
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
            people={portraits}
            sections={sections}
            selectedId={selected}
            backLabel={tagOrigin === "room" ? "← Back to Room" : "← Tags"}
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
            sections={sections}
            sort={String(data.settings.tags_hub_sort || "manual")}
            onSort={(sort) => persist({ tags_hub_sort: sort })}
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
      <DialogHost model={model} slot="closing" />
      {notice && (
        <div className="toast" role="status" onClick={() => setNotice("")}>
          {notice}
        </div>
      )}
    </>
  );
}
