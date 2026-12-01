import { invoke } from "@tauri-apps/api/core";

/** A saved tag filter. It never owns portraits; people stay in their home page. */
export interface ThemePage {
  id: string;
  name: string;
  matchMode: "any" | "all";
  /** `null` uses the theme of the first shown tag. */
  themeId: string | null;
  showTagIds: string[];
  hideTagIds: string[];
}

export type ThemePageInput = Omit<ThemePage, "id"> & { id: string | null };

export const themePagesApi = {
  save: (input: ThemePageInput) => invoke<string>("save_theme_page", { input }),
  delete: (pageId: string) => invoke<void>("delete_theme_page", { pageId }),
};
