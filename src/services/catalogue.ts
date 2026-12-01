import { invoke } from "@tauri-apps/api/core";
import type { Portrait, Section } from "../types/domain";
import type { TagSnapshot } from "../features/tags/types";
import type {
  DeleteScope,
  DeleteAllResult,
} from "../features/delete-all/types";
export interface CataloguePageInfo {
  id: string;
  name: string;
}
export interface NewCatalogueColumn {
  name: string;
  color: string;
  starterSlot?: string;
}
export interface Snapshot {
  pages?: CataloguePageInfo[];
  edition?: "desktop" | "laptop";
  workspace?: import("../features/workspace/types").WorkspaceSnapshot;
  doubleClickInterval?: number;
  sections: Section[];
  portraits: Portrait[];
  settings: Record<string, unknown>;
  tags?: TagSnapshot;
  themePages?: import("../features/theme-pages/types").ThemePage[];
}
export interface PortraitInput {
  id: string | null;
  tagIds?: string[];
  sectionId: string;
  displayName: string;
  linkedFolderPath: string | null;
  notes: string;
}
export const catalogue = {
  createPage: (name: string, columns: NewCatalogueColumn[]) =>
    invoke<string>("create_catalogue_page", { name, columns }),
  renamePage: (pageId: string, name: string) =>
    invoke<void>("rename_catalogue_page", { pageId, name }),
  deletePage: (pageId: string) =>
    invoke<void>("delete_catalogue_page", { pageId }),
  createColumn: (pageId: string, { name, color }: NewCatalogueColumn) =>
    invoke<void>("create_catalogue_column", { pageId, name, color }),
  move: (id: string, sectionId: string, beforeId: string | null) =>
    invoke<void>("move_portrait", { id, sectionId, beforeId }),
  load: () => invoke<Snapshot>("load_catalogue"),
  save: (input: PortraitInput, thumbnailSource: string | null = null) =>
    invoke<string>("save_portrait", { input, thumbnailSource }),
  saveImageBytes: (input: PortraitInput, bytes: number[]) =>
    invoke<string>("save_portrait_image_bytes", { input, bytes }),
  delete: (id: string) => invoke<void>("delete_portrait", { id }),
  deleteAll: (scope: DeleteScope, password: string, expectedIds: string[]) =>
    invoke<DeleteAllResult>("delete_all_portraits", {
      scope,
      password,
      expectedIds,
    }),
  deleteSection: (
    id: string,
    destination: string | null,
    expectedCount: number,
  ) => invoke<void>("delete_section", { id, destination, expectedCount }),
  settings: (
    values: Record<string, unknown>,
    sections: Section[] = [],
    restoreIds?: string[],
  ) =>
    invoke<void>("save_settings", {
      sections,
      values,
      ...(restoreIds && { restoreIds }),
    }),
};
