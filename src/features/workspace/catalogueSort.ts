import type { Portrait } from "../../types/domain";
import type { Review } from "../power/types";

export const catalogueOrders = {
  manual: "My arrangement",
  name: "Name",
  created: "Recently added",
  edited: "Last edited",
  rating: "Highest rated",
};
export type CatalogueOrder = keyof typeof catalogueOrders;
const names = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

export function sortCatalogue(
  people: Portrait[],
  order: CatalogueOrder,
  reviews: Review[],
) {
  if (order === "manual") return people;
  const sorted = [...people];
  if (order === "name")
    return sorted.sort((a, b) => names.compare(a.displayName, b.displayName));
  if (order === "rating") {
    const ratings = new Map(reviews.map((r) => [r.portrait_id, r.rating]));
    return sorted.sort(
      (a, b) => (ratings.get(b.id) ?? 0) - (ratings.get(a.id) ?? 0),
    );
  }
  const field = order === "created" ? "createdAt" : "updatedAt";
  return sorted.sort((a, b) => b[field].localeCompare(a[field]));
}
