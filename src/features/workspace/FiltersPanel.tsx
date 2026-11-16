import type { Portrait } from "../../types/domain";
import type { Tag } from "../tags/types";
import { defaultFilters, type Filters, type WorkspaceSnapshot } from "./types";
export function FiltersPanel({
  value,
  onChange,
  query,
  onQuery,
  tags,
  data,
  count,
  onShow,
  onSave,
}: {
  value: Filters;
  onChange: (f: Filters) => void;
  query: string;
  onQuery: (q: string) => void;
  tags: Tag[];
  data: WorkspaceSnapshot;
  count: number;
  onShow: () => void;
  onSave: () => void;
  people?: Portrait[];
}) {
  const set = (change: Partial<Filters>) => onChange({ ...value, ...change });
  return (
    <section aria-label="Advanced portrait filters">
      <h2>Find the portraits you need</h2>
      <p>
        Filters combine with search. Your catalogue records stay in their
        original order.
      </p>
      <div className="tools-form-grid">
        <label>
          Search names, notes and custom fields
          <input value={query} onChange={(e) => onQuery(e.target.value)} />
        </label>
        <label>
          Photo
          <select
            aria-label="Photo"
            value={value.photo}
            onChange={(e) => set({ photo: e.target.value as Filters["photo"] })}
          >
            <option value="any">Any photo status</option>
            <option value="missing">No photo</option>
            <option value="present">Has photo</option>
          </select>
        </label>
        <label>
          Folder link
          <select
            aria-label="Folder link"
            value={value.folder}
            onChange={(e) =>
              set({ folder: e.target.value as Filters["folder"] })
            }
          >
            <option value="any">Any folder status</option>
            <option value="unlinked">No folder link</option>
            <option value="unavailable">Unavailable / disconnected</option>
            <option value="available">Available</option>
            <option value="unknown">Not checked</option>
          </select>
        </label>
        <label>
          Added
          <select
            aria-label="Added"
            value={value.days}
            onChange={(e) => set({ days: Number(e.target.value) })}
          >
            <option value={0}>Any time</option>
            {[1, 7, 30, 90].map((n) => (
              <option value={n} key={n}>
                Last {n} {n === 1 ? "day" : "days"}
              </option>
            ))}
          </select>
        </label>
        <label>
          Custom field
          <select
            aria-label="Custom field"
            value={value.fieldId}
            onChange={(e) => set({ fieldId: e.target.value })}
          >
            <option value="">Any field</option>
            {data.fields.map((f) => (
              <option value={f.id} key={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Field contains
          <input
            disabled={!value.fieldId}
            value={value.fieldValue}
            onChange={(e) => set({ fieldValue: e.target.value })}
          />
        </label>
      </div>
      <div className="tools-checks">
        <label>
          <input
            type="checkbox"
            checked={value.unnamed}
            onChange={(e) => set({ unnamed: e.target.checked })}
          />
          Unnamed / dummy names
        </label>
        <label>
          <input
            type="checkbox"
            checked={value.untagged}
            onChange={(e) => set({ untagged: e.target.checked })}
          />
          No collections
        </label>
        <label>
          <input
            type="checkbox"
            checked={value.shortlist}
            onChange={(e) => set({ shortlist: e.target.checked })}
          />
          Shortlist only
        </label>
      </div>
      <fieldset>
        <legend>Collections</legend>
        <label>
          Match
          <select
            aria-label="Match"
            value={value.tagMode}
            onChange={(e) =>
              set({ tagMode: e.target.value as Filters["tagMode"] })
            }
          >
            <option value="all">All selected collections</option>
            <option value="any">Any selected collection</option>
          </select>
        </label>
        <div className="tools-checks">
          {tags.map((t) => (
            <label key={t.id}>
              <input
                type="checkbox"
                checked={value.tags.includes(t.id)}
                onChange={(e) =>
                  set({
                    tags: e.target.checked
                      ? [...value.tags, t.id]
                      : value.tags.filter((id) => id !== t.id),
                  })
                }
              />
              {t.name}
            </label>
          ))}
          {!tags.length && <p>No collections yet.</p>}
        </div>
      </fieldset>
      <div className="tools-actions">
        <strong>{count} matching portraits</strong>
        <button className="primary" onClick={onShow}>
          View matches
        </button>
        <button onClick={onSave}>Save this filter…</button>
        <button
          onClick={() => {
            onChange({ ...defaultFilters });
            onQuery("");
          }}
        >
          Clear filters and search
        </button>
      </div>
      <p className="tools-muted">
        Folder filters use the last check. Use Folder links to refresh
        disconnected or missing paths.
      </p>
    </section>
  );
}
