import type { Portrait, Section } from "../../types/domain";
import type { CataloguePageInfo } from "../../services/catalogue";
import { sectionPage } from "../../state/cataloguePages";
import type { ThemePage } from "./types";

/** True when the person passes the page's show and hide tag rules. */
export function matchesThemePage(
  page: Pick<ThemePage, "matchMode" | "showTagIds" | "hideTagIds">,
  person: Pick<Portrait, "tagIds">,
) {
  if (!page.showTagIds.length) return false;
  const tags = new Set(person.tagIds ?? []);
  const shown =
    page.matchMode === "all"
      ? page.showTagIds.every((id) => tags.has(id))
      : page.showTagIds.some((id) => tags.has(id));
  return shown && !page.hideTagIds.some((id) => tags.has(id));
}

export interface HomeColumn {
  section: Section;
  pageName: string;
  count: number;
}

/**
 * Matching people in their catalogue order: home page, then column, then their
 * place in that column. The home columns are returned for the column filter.
 */
export function themePagePeople(
  page: ThemePage,
  people: Portrait[],
  sections: Section[],
  pages: CataloguePageInfo[],
) {
  const pageOrder = new Map(pages.map((p, index) => [p.id, index]));
  const pageNames = new Map(pages.map((p) => [p.id, p.name]));
  const sectionById = new Map(sections.map((s) => [s.id, s]));
  const rank = (person: Portrait) => {
    const section = sectionById.get(person.sectionId);
    return [
      pageOrder.get(sectionPage(person.sectionId)) ?? pages.length,
      section?.position ?? Number.MAX_SAFE_INTEGER,
    ] as const;
  };
  const matched = people
    .filter((person) => matchesThemePage(page, person))
    .sort((a, b) => {
      const [pageA, columnA] = rank(a);
      const [pageB, columnB] = rank(b);
      return (
        pageA - pageB ||
        columnA - columnB ||
        a.sectionId.localeCompare(b.sectionId) ||
        a.sortOrder - b.sortOrder ||
        a.displayName.localeCompare(b.displayName)
      );
    });
  const columns: HomeColumn[] = [];
  for (const person of matched) {
    const last = columns[columns.length - 1];
    if (last?.section.id === person.sectionId) {
      last.count += 1;
      continue;
    }
    const section = sectionById.get(person.sectionId);
    if (!section) continue;
    columns.push({
      section,
      pageName: pageNames.get(sectionPage(section.id)) ?? "Catalogue",
      count: 1,
    });
  }
  return { people: matched, columns };
}
