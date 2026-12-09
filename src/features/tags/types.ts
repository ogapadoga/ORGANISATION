export interface CollectionFolder {
  id: string;
  name: string;
}
export interface Tag {
  folderId?: string | null;
  id: string;
  name: string;
  slug: string;
  description: string;
  themeId: string;
  overrides: Record<string, string | number | boolean>;
  pinned: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}
export interface ThemePreset {
  id: string;
  name: string;
  baseThemeId: string;
  overrides: Tag["overrides"];
}
export interface TagSnapshot {
  folders?: CollectionFolder[];
  tags: Tag[];
  memberships: { portraitId: string; tagId: string; sortOrder: number }[];
  presets: ThemePreset[];
  backgroundRoot?: string;
}
export const emptyTags: TagSnapshot = {
  tags: [],
  memberships: [],
  presets: [],
};
export type TagInput = Pick<
  Tag,
  "name" | "description" | "themeId" | "overrides" | "pinned"
> & { id: string | null };
export type ChipVisibility = "hide" | "first" | "three" | "all";
export const chipHeight = (v: ChipVisibility) =>
  ({ hide: 0, first: 24, three: 74, all: 74 })[v];
export const basicPresets = [
  ["lunar", "Lunar Ritual"],
  ["crimson", "Crimson Cathedral"],
  ["gothic", "Gothic Manor"],
  ["celestial", "Celestial Archive"],
  ["editorial", "Luxury Editorial"],
  ["romantic", "Soft Romantic"],
  ["corporate", "Corporate Intelligence"],
  ["vault", "Data Vault"],
  ["earth", "Earth Archive"],
  ["minimal", "Minimal Monochrome"],
] as const;
/** A collection that several of a portrait's closest look-alikes belong to. */
export interface CollectionSuggestion {
  id: string;
  votes: number;
  neighbours: number;
}
