import type { Portrait } from "../../types/domain";
export function reviewSelection(people: Portrait[], ids: string[]) {
  const byId = new Map(people.map((person) => [person.id, person]));
  return ids
    .map((id) => byId.get(id))
    .filter((person): person is Portrait => !!person);
}
