import type { Portrait, Section } from "../types/domain";
export const defaultSections: Section[] = ["Blush", "Powder", "Cream"].map(
  (name, position) => ({
    id: name.toLowerCase(),
    name,
    color: ["#FAE0EE", "#E3EBF1", "#F5EEDB"][position],
    position,
    isVisible: true,
    createdAt: "",
    updatedAt: "",
  }),
);
export function makeFixtures(count: number): Portrait[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `fixture-${i}`,
    sectionId: defaultSections[i % 3].id,
    displayName: `Portrait ${String(i + 1).padStart(4, "0")}`,
    thumbnailPath: null,
    linkedFolderPath: null,
    notes: "Local development fixture",
    sortOrder: Math.floor(i / 3),
    lastFolderStatus: null,
    lastOpenedAt: null,
    createdAt: "",
    updatedAt: "",
  }));
}
