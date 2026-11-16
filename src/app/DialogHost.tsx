import { ActionsMenu } from "../components/ActionsMenu";
import { DeleteCategoryDialog } from "../components/DeleteCategoryDialog";
import { DeleteDialog } from "../components/DeleteDialog";
import { PortraitDialog } from "../components/PortraitDialog";
import { RenameCategoryDialog } from "../components/RenameCategoryDialog";
import { SettingsDialog } from "../components/SettingsDialog";
import { DeleteAllDialog } from "../features/delete-all/DeleteAllDialog";
import { ImageImportDialog } from "../features/jpg-import/ImageImportDialog";
import { CommandPalette } from "../features/power/CommandPalette";
import { PortraitProfile } from "../features/profile/PortraitProfile";
import { PortraitReview } from "../features/review/PortraitReview";
import { reviewSelection } from "../features/review/selection";
import { TagAssignment } from "../features/tags/TagAssignment";
import { ThumbnailAdjuster } from "../features/thumbnail/ThumbnailAdjuster";
import { commitCrop } from "../features/thumbnail/service";
import { PortraitActionsMenu } from "../features/workspace/PortraitActionsMenu";
import { catalogue } from "../services/catalogue";

import type { AppModel } from "./useAppModel";

// Slots retain the original sibling order without adding DOM wrappers.
export function DialogHost({
  model,
  slot,
}: {
  model: AppModel;
  slot: "commands" | "portraits" | "closing";
}) {
  const {
    tagging,
    setTagging,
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
    review,
    setReview,
    data,
    setNotice,
    reload,
    act,
    flushSettings,
    laptop,
    page,
    navigate,
    openTag,
    focus,
    setSelected,
    addSection,
    menu,
    setMenu,
    menuPosition,
    sectionMenu,
    setSectionMenu,
    viewMenu,
    setColourSection,
    imageImport,
    setImageImport,
    pickImages,
    folder,
    canvas,
    resetView,
    workspace,
    showTools,
    zenMode,
    zenModeRef,
    reviewFullscreen,
    tagData,
    openSettings,
    openStudio,
    sections,
    portraits,
    profilePortrait,
    showFolder,
    setFocus,
    add,
    openReview,
  } = model;
  return (
    <>
      {slot === "commands" && (
        <>
          {commandsOpen && (
            <CommandPalette
              destinations={[
                { name: "Notes", run: () => navigate("notes") },
                { name: "Director’s Desk", run: () => navigate("director") },
                { name: "Collections", run: model.openTagsHub },
                { name: "Appearance", run: () => navigate("customise") },
                { name: "Catalogue settings", run: openSettings },
              ]}
              people={portraits}
              tags={tagData.tags}
              onClose={() => setCommandsOpen(false)}
              onPortrait={setProfileId}
              onTag={openTag}
              onStudio={openStudio}
              onRoom={() => navigate("room")}
              onReset={() => {
                navigate("portraits");
                resetView();
              }}
              onTools={() => showTools("links")}
            />
          )}
        </>
      )}
      {slot === "portraits" && (
        <>
          {editing !== undefined && (
            <PortraitDialog
              portrait={editing}
              sectionId={addSection}
              sections={sections}
              onClose={() => setEditing(undefined)}
              onSaved={reload}
              tags={tagData.tags}
            />
          )}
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
                (section) => section.id === profilePortrait.sectionId,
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
          )}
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
                    setFocus(focus === sectionMenu.id ? null : sectionMenu.id),
                },
                {
                  label: "Catalogue settings",
                  disabled: laptop,
                  run: openSettings,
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
                // Keep pending preferences ahead of the mutation and reload;
                // covered by the native persistence and workflow race suites.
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
                  (portrait) => portrait.sectionId === deletingCategory.id,
                ).length
              }
              onClose={() => setDeletingCategory(null)}
              onDelete={async (destination) => {
                // Keep pending preferences ahead of the mutation and reload;
                // covered by the native persistence and workflow race suites.
                await flushSettings();
                await catalogue.deleteSection(
                  deletingCategory.id,
                  destination,
                  portraits.filter(
                    (portrait) => portrait.sectionId === deletingCategory.id,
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
              onDelete={() => act(() => catalogue.delete(deleting.id))}
            />
          )}
          {tagging && (
            <TagAssignment
              portraitIds={[tagging.id]}
              initial={
                data.portraits.find((p) => p.id === tagging.id)?.tagIds ?? []
              }
              tags={tagData.tags}
              onClose={() => setTagging(null)}
              onSaved={reload}
            />
          )}
        </>
      )}
      {slot === "closing" && (
        <>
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
        </>
      )}
    </>
  );
}
