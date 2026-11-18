import type { Member, RoundMember } from "./types";
import type { Portrait } from "../../types/domain";

export function projectRoster(
  members: Member[],
  byId: Map<string, Portrait>,
): RoundMember[] {
  return members.map((m) => ({
    id: m.portrait_id,
    name: byId.get(m.portrait_id)?.displayName ?? "Unavailable portrait",
    rating: m.rating,
    decision: m.decision,
    notes: m.notes,
  }));
}

export function compareRounds(before: RoundMember[], after: RoundMember[]) {
  const previous = new Map(
    before.map((member, i) => [member.id, { member, position: i + 1 }]),
  );
  const changes: { id: string; name: string; details: string[] }[] = [];
  for (const [i, m] of after.entries()) {
    const old = previous.get(m.id);
    const details: string[] = [];
    if (!old) details.push(`Added at position ${i + 1}`);
    else {
      previous.delete(m.id);
      if (old.position !== i + 1)
        details.push(`Position ${old.position} → ${i + 1}`);
      for (const field of ["name", "rating", "decision", "notes"] as const) {
        if (old.member[field] !== m[field])
          details.push(
            `${{ name: "Name", rating: "Rating", decision: "Decision", notes: "Project note" }[field]}: ${old.member[field] || (field === "rating" ? "0" : "(empty)")} → ${m[field] || (field === "rating" ? "0" : "(empty)")}`,
          );
      }
    }
    if (details.length) changes.push({ id: m.id, name: m.name, details });
  }
  for (const { member, position } of previous.values())
    changes.push({
      id: member.id,
      name: member.name,
      details: [`Removed from position ${position}`],
    });
  return changes;
}
