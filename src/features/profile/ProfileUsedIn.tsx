import { useContext, type ReactNode } from "react";
import type { Portrait } from "../../types/domain";
import { usePowerContext } from "../power/PowerContext";
import { readRule, roomPeople } from "../power/rules";
import type { SearchTarget } from "../power/workspaceSearch";
import { WorkspaceContext } from "../workspace/WorkspaceContext";

type Destination = Extract<SearchTarget, { page: "power" }>;
interface Link {
  name: string;
  target: Destination;
}

export function ProfileUsedIn({
  portrait,
  onOpen,
  children,
}: {
  portrait: Portrait;
  onOpen: (target: Destination) => void;
  children: ReactNode;
}) {
  const power = usePowerContext();
  const workspace = useContext(WorkspaceContext)?.data;
  const data = power?.data;
  const memberIds = new Set(
    data?.project_people
      .filter((m) => m.portrait_id === portrait.id)
      .map((m) => m.project_id),
  );
  const projects: Link[] = (data?.projects ?? [])
    .filter((p) => memberIds.has(p.id))
    .map((p) => ({
      name: p.name,
      target: {
        page: "power",
        tab: "projects",
        id: p.id,
        memberId: portrait.id,
      },
    }));
  const rooms: Link[] = data
    ? data.smart_rooms
        .filter(
          (r) =>
            roomPeople([portrait], data, readRule(r.rule_json), workspace)
              .length,
        )
        .map((r) => ({
          name: r.name,
          target: { page: "power", tab: "smart", id: r.id },
        }))
    : [];
  function links(title: string, items: Link[], empty: string) {
    return (
      <section className="profile-group" aria-label={title}>
        <h4>{title}</h4>
        {items.length ? (
          <div className="profile-usage-links">
            {items.map(({ name, target }) => (
              <button
                type="button"
                key={target.id}
                onClick={() => onOpen(target)}
              >
                {name}
              </button>
            ))}
          </div>
        ) : (
          <p>{empty}</p>
        )}
      </section>
    );
  }
  return (
    <section className="profile-group" aria-label="Used in">
      <h3>Used in</h3>
      {children}
      {power?.error && <p role="alert">{power.error}</p>}
      {links("Studio projects", projects, "No project memberships.")}
      {links("Smart Rooms", rooms, "No matching Smart Rooms.")}
    </section>
  );
}
