import type { Dispatch, SetStateAction } from "react";
import type { useCatalogue } from "../state/useCatalogue";
import type { usePortraitCanvas } from "../features/portrait-size/usePortraitCanvas";
import type { useProfileActivation } from "../features/profile/useProfileActivation";
import type { PowerTab } from "../features/power/PowerPage";
import type { AppPage } from "./useAppNavigation";
import type { DeleteReview, DeleteScope } from "../features/delete-all/types";
import { sidebarWidth } from "../features/sidebar/SidebarResizeHandle";
export const COLLAPSED_RAIL_WIDTH = 64;
type Catalogue = ReturnType<typeof useCatalogue>;
interface Options {
  data: Catalogue["data"];
  theme: "light" | "dark";
  persist: Catalogue["persist"];
  flushSettings: Catalogue["flushSettings"];
  setSettings: (value: boolean) => void;
  setStudio: (value: { tab: PowerTab; roomId?: string }) => void;
  navigate: (page: AppPage) => void;
  canvas: Pick<ReturnType<typeof usePortraitCanvas>, "stopMotion">;
  profileActivation: ReturnType<typeof useProfileActivation>;
  setProfileId: (id: string | null) => void;
  setEditingMode: Dispatch<
    SetStateAction<"photo" | "names" | "folders" | null>
  >;
  setZoomTool: (value: boolean) => void;
  setColourSection: (value: string | null) => void;
  setMomentumOpen: (value: boolean) => void;
  setDeleteReview: (value: DeleteReview | null) => void;
  focus: string | null;
  windowWidth: number;
  flushSettingsInBackground: () => void;
}
/** Shared entry points preserve the original mutation and flush ordering. */
export function useAppActions(o: Options) {
  const { data, persist, canvas, profileActivation } = o;
  const collapsed = data?.settings.sidebar_collapsed === true;
  function openSettings() {
    // useAppActions.test.ts verifies both the pending barrier and failure path.
    void o
      .flushSettings()
      .then(() => o.setSettings(true))
      .catch(() => {
        /* SettingsWriter reports the failure and retains edits; keep the dialog closed. */
      });
  }
  function openStudio(tab: PowerTab = "projects", roomId?: string) {
    o.setStudio({ tab, roomId });
    o.navigate("power");
  }
  function toggleTheme() {
    persist({
      ui_theme: o.theme === "dark" ? "light" : "dark",
      ui_palette: "minimal",
    });
  }
  function reviewDeleteAll(scope: DeleteScope, name: string) {
    const targets = (data?.portraits ?? []).filter((p) =>
      scope.kind === "category"
        ? p.sectionId === scope.id
        : p.tagIds?.includes(scope.id),
    );
    if (!targets.length) return;
    profileActivation?.cancel();
    o.setProfileId(null);
    o.setEditingMode(null);
    o.setZoomTool(false);
    o.setColourSection(null);
    o.setMomentumOpen(false);
    o.setDeleteReview({ scope, name, expectedIds: targets.map((p) => p.id) });
  }
  function deleteAllInFocus() {
    const section = data?.sections.find((s) => s.id === o.focus);
    if (section)
      reviewDeleteAll({ kind: "category", id: section.id }, section.name);
  }
  const sidebar = {
    width: sidebarWidth(data?.settings.sidebar_width, o.windowWidth),
    collapsed,
    onWidth: (width: number) => persist({ sidebar_width: width }, [], true),
    onToggle: () => {
      canvas.stopMotion();
      persist({ sidebar_collapsed: !collapsed });
    },
    onFlush: o.flushSettingsInBackground,
    onBegin: () => {
      canvas.stopMotion();
      profileActivation?.cancel();
    },
  };
  return {
    openSettings,
    openStudio,
    toggleTheme,
    sidebar,
    reviewDeleteAll,
    deleteAllInFocus,
  };
}
