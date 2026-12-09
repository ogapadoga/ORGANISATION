import { invoke } from "@tauri-apps/api/core";
import type { CollectionSuggestion, TagInput, TagSnapshot, Tag } from "./types";
export const tagsApi = {
  load: () => invoke<TagSnapshot>("load_tags"),
  save: (input: TagInput, folderId?: string) =>
    invoke<string>("save_tag", {
      input,
      ...(folderId !== undefined && { folderId }),
    }),
  saveFolder: (id: string | null, name: string) =>
    invoke<string>("save_collection_folder", { id, name }),
  moveToFolder: (
    tagId: string,
    folderId: string,
    previousFolderId: string | null,
  ) =>
    invoke<void>("move_collection_to_folder", {
      tagId,
      folderId,
      previousFolderId,
    }),
  removeFolder: (id: string) =>
    invoke<void>("remove_collection_folder", { id }),
  assign: (
    portraitIds: string[],
    tagIds: string[],
    mode: "add" | "remove" | "replace",
  ) => invoke<void>("assign_tags", { portraitIds, tagIds, mode }),
  /** Collections shared by the portrait's indexed look-alikes; empty without an index. */
  suggest: (id: string) =>
    invoke<CollectionSuggestion[]>("suggest_collections", { id }),
  delete: (id: string) => invoke<void>("delete_tag", { id }),
  merge: (source: string, target: string) =>
    invoke<void>("merge_tags", { source, target }),
  order: (ids: string[]) => invoke<void>("order_tags", { ids }),
  movePerson: (tag: string, portrait: string, before: string) =>
    invoke<void>("move_tag_person", { tag, portrait, before }),
  savePreset: (name: string, base: string, overrides: Tag["overrides"]) =>
    invoke<string>("save_tag_preset", { name, base, overrides }),
  importBackground: (path: string) =>
    invoke<string>("import_room_background", { path }),
};
