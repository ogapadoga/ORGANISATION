import { EmptyState } from "../../components/EmptyState";
import { useContext, useState } from "react";
import { WorkspaceContext } from "../workspace/WorkspaceContext";
import type { Tag } from "../tags/types";
import { usePowerContext } from "./PowerContext";
import { emptyRule, type RoomRule } from "./types";
import { readRule, roomPeople } from "./rules";
import { ConfirmButton } from "./ProfileExtras";
import { PowerRoster } from "./PowerRoster";
export function SmartRoomDoors({ onOpen }: { onOpen: (id: string) => void }) {
  const power = usePowerContext();
  const workspace = useContext(WorkspaceContext)?.data;
  if (!power?.data.smart_rooms.length) return null;
  return (
    <section aria-label="Smart Rooms">
      <h2>Smart Rooms</h2>
      <div className="power-doors">
        {power.data.smart_rooms.map((room) => (
          <button
            key={room.id}
            style={{ background: room.colour }}
            onClick={() => onOpen(room.id)}
          >
            <strong>{room.name}</strong>
            <span>
              {
                roomPeople(
                  power.people,
                  power.data,
                  readRule(room.rule_json),
                  workspace,
                ).length
              }{" "}
              portraits · updates automatically →
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
export function RoomsPanel({
  tags,
  initialId,
  onProfile,
}: {
  tags: Tag[];
  initialId?: string;
  onProfile: (id: string) => void;
}) {
  const power = usePowerContext()!,
    [id, setId] = useState<string | null>(initialId ?? null),
    [name, setName] = useState(""),
    [colour, setColour] = useState("#E3EBF1"),
    [rule, setRule] = useState<RoomRule>({ ...emptyRule }),
    [editor, setEditor] = useState(false);
  const workspace = useContext(WorkspaceContext)?.data;
  const selected = power.data.smart_rooms.find((r) => r.id === id),
    activeRule = selected ? readRule(selected.rule_json) : rule,
    shown = roomPeople(power.people, power.data, activeRule, workspace);
  const edit = (roomId: string | null) => {
    const room = power.data.smart_rooms.find((r) => r.id === roomId);
    setId(roomId);
    setName(room?.name ?? "");
    setColour(room?.colour ?? "#E3EBF1");
    setRule(room ? readRule(room.rule_json) : { ...emptyRule });
    setEditor(true);
  };
  function setBound(fieldId: string, side: "min" | "max", value: string) {
    setRule((previous) => {
      const range = {
        min: "",
        max: "",
        ...previous.fieldRanges.find((r) => r.fieldId === fieldId),
        fieldId,
        [side]: value,
      };
      const remaining = previous.fieldRanges.filter(
        (r) => r.fieldId !== fieldId,
      );
      return {
        ...previous,
        fieldRanges: range.min || range.max ? [...remaining, range] : remaining,
      };
    });
  }
  return (
    <section className="power-panel">
      <h2>Smart Rooms</h2>
      <p>
        Rules select matching portraits live. Project rules use that project's
        decisions; other Rooms use catalogue ratings.
      </p>
      {!power.data.smart_rooms.length && !editor ? (
        <EmptyState
          icon="collections"
          title="Create a Smart Room"
          description="Save a set of rules to gather matching portraits automatically."
          action={<button onClick={() => edit(null)}>+ New Smart Room</button>}
        />
      ) : (
        <button onClick={() => edit(null)}>+ New Smart Room</button>
      )}
      <SmartRoomDoors
        onOpen={(roomId) => {
          setId(roomId);
          setEditor(false);
        }}
      />
      {selected && (
        <div className="power-row">
          <h3>{selected.name}</h3>
          <button onClick={() => edit(selected.id)}>Edit rules</button>
          <ConfirmButton
            deleteProtection
            disabled={power.busy}
            onConfirm={() =>
              void power
                .run({ kind: "deleteRoom", id: selected.id })
                .then((ok) => {
                  if (ok) {
                    setId(null);
                    setEditor(false);
                  }
                })
            }
          >
            Delete Smart Room
          </ConfirmButton>
        </div>
      )}
      {editor && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void power
              .run({ kind: "room", id, name, rule, colour })
              .then((ok) => {
                if (ok) setEditor(false);
              });
          }}
        >
          <label>
            Name
            <input
              value={name}
              required
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div className="power-row">
            <label>
              Colour
              <input
                type="color"
                value={colour}
                onChange={(e) => setColour(e.target.value)}
              />
            </label>
            <label>
              Search
              <input
                value={rule.query}
                onChange={(e) => setRule({ ...rule, query: e.target.value })}
              />
            </label>
            <label>
              Minimum rating
              <select
                value={rule.minRating}
                onChange={(e) =>
                  setRule({ ...rule, minRating: Number(e.target.value) })
                }
              >
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <label>
              Decision
              <select
                value={rule.decision}
                onChange={(e) =>
                  setRule({
                    ...rule,
                    decision: e.target.value as RoomRule["decision"],
                  })
                }
              >
                {["any", "pick", "reject", "undecided"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Folder
              <select
                value={rule.folder}
                onChange={(e) =>
                  setRule({
                    ...rule,
                    folder: e.target.value as RoomRule["folder"],
                  })
                }
              >
                {["any", "available", "unavailable", "unlinked"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Project
              <select
                value={rule.projectId ?? ""}
                onChange={(e) =>
                  setRule({ ...rule, projectId: e.target.value || null })
                }
              >
                <option value="">All catalogue portraits</option>
                {power.data.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Collection match
            <select
              value={rule.tagMode}
              onChange={(e) =>
                setRule({ ...rule, tagMode: e.target.value as "all" | "any" })
              }
            >
              <option value="all">All selected collections</option>
              <option value="any">Any selected collection</option>
            </select>
          </label>
          <div className="power-checks">
            {tags.map((tag) => (
              <label key={tag.id}>
                <input
                  type="checkbox"
                  checked={rule.tagIds.includes(tag.id)}
                  onChange={(e) =>
                    setRule({
                      ...rule,
                      tagIds: e.target.checked
                        ? [...rule.tagIds, tag.id]
                        : rule.tagIds.filter((t) => t !== tag.id),
                    })
                  }
                />
                {tag.name}
              </label>
            ))}
          </div>
          {!!tags.length && (
            <fieldset>
              <legend>Exclude collections</legend>
              <div className="power-checks">
                {tags.map((tag) => (
                  <label key={tag.id}>
                    <input
                      type="checkbox"
                      checked={rule.excludedTagIds.includes(tag.id)}
                      onChange={(e) =>
                        setRule({
                          ...rule,
                          excludedTagIds: e.target.checked
                            ? [...rule.excludedTagIds, tag.id]
                            : rule.excludedTagIds.filter((id) => id !== tag.id),
                        })
                      }
                    />
                    {tag.name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {workspace?.fields
            .filter((f) => f.kind !== "text")
            .map((field) => {
              const range = rule.fieldRanges.find(
                (r) => r.fieldId === field.id,
              );
              return (
                <fieldset key={field.id}>
                  <legend>{field.name}</legend>
                  <div className="power-row">
                    {(["min", "max"] as const).map((side) => (
                      <label key={side}>
                        {side === "min" ? "From" : "To"}
                        <input
                          type={field.kind}
                          step={field.kind === "number" ? "any" : undefined}
                          value={range?.[side] ?? ""}
                          min={
                            side === "max" ? range?.min || undefined : undefined
                          }
                          max={
                            side === "min" ? range?.max || undefined : undefined
                          }
                          onChange={(e) =>
                            setBound(field.id, side, e.target.value)
                          }
                        />
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            })}
          {rule.fieldRanges
            .filter(
              (range) =>
                !workspace?.fields.some((field) => field.id === range.fieldId),
            )
            .map((range) => (
              <p key={range.fieldId}>
                A field used in this range was removed.{" "}
                <button
                  type="button"
                  onClick={() =>
                    setRule({
                      ...rule,
                      fieldRanges: rule.fieldRanges.filter(
                        (r) => r.fieldId !== range.fieldId,
                      ),
                    })
                  }
                >
                  Remove unavailable range
                </button>
              </p>
            ))}
          {rule.excludedTagIds.some(
            (id) => !tags.some((tag) => tag.id === id),
          ) && (
            <button
              type="button"
              onClick={() =>
                setRule({
                  ...rule,
                  excludedTagIds: rule.excludedTagIds.filter((id) =>
                    tags.some((tag) => tag.id === id),
                  ),
                })
              }
            >
              Clear unavailable exclusions
            </button>
          )}
          <p>
            {roomPeople(power.people, power.data, rule, workspace).length}{" "}
            matches now. Folder rules use the last link check.
          </p>
          <div className="power-row">
            <button disabled={power.busy}>Save Smart Room</button>
            <button type="button" onClick={() => setEditor(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {selected && !editor && (
        <PowerRoster people={shown} onProfile={onProfile} />
      )}
    </section>
  );
}
