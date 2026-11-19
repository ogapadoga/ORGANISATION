import type { Snapshot } from "../services/catalogue";

export const mainCatalogue = { id: "main", name: "Main catalogue" };

export function sectionPage(id: string) {
  const delimiter = id.indexOf("--");
  return delimiter < 0 ? mainCatalogue.id : id.slice(0, delimiter);
}

export function pageCatalogue(data: Snapshot) {
  const pages = data.pages ?? [mainCatalogue];
  const active =
    pages.find((p) => p.id === data.settings.active_catalogue_page) ??
    mainCatalogue;
  const sections = data.sections.filter((s) => sectionPage(s.id) === active.id);
  const portraits = data.portraits.filter(
    (p) => sectionPage(p.sectionId) === active.id,
  );
  return { ...data, pages, active, sections, portraits };
}
