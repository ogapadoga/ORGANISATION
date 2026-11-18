import { useContext, useEffect, useState, type ReactNode } from "react";
import type { Portrait } from "../../types/domain";
import { userMessage } from "../../services/errors";
import { director } from "../director/service";
import { usePowerContext } from "../power/PowerContext";
import { readRule, roomPeople } from "../power/rules";
import type { SearchTarget } from "../power/workspaceSearch";
import { WorkspaceContext } from "../workspace/WorkspaceContext";

type Destination = Extract<SearchTarget, { page: "power" | "director" }>;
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
  const [canvases, setCanvases] = useState<Link[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setCanvases(null);
    setError("");
    director
      .load()
      .then((boards) => {
        if (!active) return;
        setCanvases(
          boards.flatMap(({ document }) => {
            const node = document.nodes.find(
              (n) => n.kind === "portrait" && n.portraitId === portrait.id,
            );
            return node
              ? [
                  {
                    name: document.name,
                    target: {
                      page: "director",
                      id: document.id,
                      nodeId: node.id,
                    },
                  },
                ]
              : [];
          }),
        );
      })
      .catch((reason) => {
        if (active)
          setError(
            userMessage(reason, "Could not load Director’s Desk canvases."),
          );
      });
    return () => {
      active = false;
    };
  }, [portrait.id, attempt]);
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
      {canvases ? (
        links(
          "Director’s Desk canvases",
          canvases,
          "No canvases use this portrait.",
        )
      ) : error ? (
        <p role="alert">
          Director’s Desk: {error}{" "}
          <button type="button" onClick={() => setAttempt((n) => n + 1)}>
            Retry
          </button>
        </p>
      ) : (
        <p role="status">Loading Director’s Desk canvases…</p>
      )}
    </section>
  );
}
