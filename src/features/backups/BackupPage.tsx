import type { Severity } from "../../state/notifications";
import { userMessage } from "../../services/errors";
import { PageHeader } from "../../components/PageHeader";
import { useCallback, useEffect, useRef, useState } from "react";
import { Modal } from "../../components/Modal";
import { ProtectedDeleteModal } from "../../components/ProtectedDeleteModal";
import { backups, type BackupSummary, type RestoreResult } from "./service";
import { SecondCopyPanel } from "./SecondCopyPanel";
import { PortraitRestore } from "./PortraitRestore";
import "./backups.css";

const date = (seconds: number) =>
  new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(seconds * 1000));
const size = (bytes: number) => {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};
export function BackupPage({
  laptop = false,
  beforeTransfer,
  settings,
  onChange,
  onRestored,
  onNotice,
}: {
  laptop?: boolean;
  beforeTransfer?: () => Promise<void>;
  settings: Record<string, unknown>;
  onNavigate: (page: "portraits" | "customise") => void;
  onChange: (values: Record<string, unknown>) => void;
  onRestored: () => Promise<unknown>;
  onNotice: (message: string, severity?: Severity) => void;
}) {
  const [items, setItems] = useState<BackupSummary[]>([]);
  const [selected, setSelected] = useState<BackupSummary | null>(null);
  const [mode, setMode] = useState<"replace" | "merge" | "roster">(
    laptop ? "roster" : "replace",
  );
  const [single, setSingle] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [deleting, setDeleting] = useState<BackupSummary | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<RestoreResult | null>(null);
  const schedule = ["off", "daily", "weekly", "changes"].includes(
    String(settings.backup_schedule),
  )
    ? String(settings.backup_schedule)
    : "off";
  const retention = Math.max(
    1,
    Math.min(30, Number(settings.backup_retention) || 7),
  );
  const pending = useRef(false);
  const listRevision = useRef(0);
  const mounted = useRef(true);
  const refresh = useCallback(async () => {
    const revision = ++listRevision.current;
    try {
      const items = await backups.list();
      if (revision === listRevision.current) setItems(items);
    } catch (error) {
      if (revision === listRevision.current) throw error;
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    void refresh().catch((error) => {
      if (mounted.current) setError(userMessage(error));
    });
    return () => {
      mounted.current = false;
      ++listRevision.current;
    };
  }, [refresh]);
  // Reserve immediately, including OS pickers, so another entry point cannot
  // replace the reviewed backup or overlap a mutation before React rerenders.
  const run = async (label: string, action: () => Promise<void>) => {
    if (pending.current) return;
    pending.current = true;
    ++listRevision.current;
    setBusy(label);
    setError("");
    try {
      await action();
    } catch (error) {
      if (mounted.current) setError(userMessage(error));
      else onNotice(userMessage(error), "error");
    } finally {
      pending.current = false;
      if (mounted.current) setBusy("");
    }
  };
  const inspect = async (path: string, arrangement = laptop) => {
    const value = await backups.inspect(path);
    if (!mounted.current) return;
    setSelected(value);
    setMode(arrangement ? "roster" : "replace");
    setConfirmed(false);
  };
  const choose = (arrangement = laptop) =>
    run("Opening backup…", async () => {
      const path = await backups.chooseImport();
      if (typeof path === "string" && mounted.current) {
        setBusy("Checking backup…");
        await inspect(path, arrangement);
      }
    });
  return (
    <div className="backup-page">
      <div className="backup-layout">
        <main className="backup-panel" aria-label="Backup and restore">
          <PageHeader
            title={laptop ? "Transfer workspace" : "Backups & recovery"}
            description="Keep your catalogue, media and appearance settings together."
            actions={
              <>
                <button
                  disabled={!!busy}
                  onClick={() =>
                    void run("Creating backup…", async () => {
                      await beforeTransfer?.();
                      await backups.create();
                      onNotice("Backup created and verified.");
                      await refresh();
                    })
                  }
                >
                  + Create backup
                </button>
                <button disabled={!!busy} onClick={() => void choose()}>
                  Open backup…
                </button>
              </>
            }
          />
          <section
            className="backup-automatic"
            aria-label="Three-column transfer"
          >
            <div>
              <h2>Move your catalogue to another computer</h2>
              <details>
                <summary>How it works</summary>
                <p>
                  Take your portraits to another computer and bring back their
                  names, photos, category and order. Matching IDs are updated;
                  other desktop portraits remain after the imported arrangement.
                  Desktop links, notes, collections and other details stay
                  intact.
                </p>
                <p>
                  Use the same workspace file to start on the laptop if you want
                  to edit existing desktop portraits. Fixed Photos per row
                  counts travel with the file; Auto adapts to each screen.
                </p>
              </details>
            </div>
            <button
              disabled={!!busy}
              onClick={() =>
                void run("Preparing workspace export…", async () => {
                  await beforeTransfer?.();
                  const item = await backups.create();
                  const exported = await backups.export(item);
                  if (exported)
                    onNotice(
                      "Workspace exported. Copy the .organisation-backup file to your other computer.",
                    );
                  await refresh();
                })
              }
            >
              Export workspace…
            </button>
            <button disabled={!!busy} onClick={() => void choose(true)}>
              Import three-column arrangement…
            </button>
          </section>
          <section
            className="backup-automatic"
            aria-labelledby="automatic-heading"
          >
            <div>
              <h2 id="automatic-heading">Automatic backups</h2>
              <p>Stored locally and rotated to the number you keep.</p>
            </div>
            <div className="backup-schedule-controls">
              <label>
                When
                <select
                  aria-label="Automatic backup schedule"
                  value={schedule}
                  onChange={(e) =>
                    onChange({ backup_schedule: e.target.value })
                  }
                >
                  <option value="off">Off</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="changes">After important changes</option>
                </select>
              </label>
              <label>
                Keep
                <input
                  aria-label="Automatic backups to keep"
                  type="number"
                  min={1}
                  max={30}
                  value={retention}
                  onChange={(e) =>
                    onChange({
                      backup_retention: Math.max(
                        1,
                        Math.min(30, Number(e.target.value)),
                      ),
                    })
                  }
                />
              </label>
            </div>
          </section>
          <SecondCopyPanel disabled={!!busy} />
          {busy && (
            <p className="backup-status" role="status">
              {busy}
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <section className="backup-list" aria-labelledby="saved-heading">
            <div className="backup-list-heading">
              <div>
                <h2 id="saved-heading">Saved backups</h2>
                <p>{items.length} available on this computer</p>
              </div>
              <button
                disabled={!!busy}
                onClick={() => void run("Refreshing backups…", refresh)}
              >
                Refresh
              </button>
            </div>
            {items.length ? (
              items.map((item) => (
                <article key={item.id}>
                  <div
                    className={`backup-kind backup-kind-${item.kind}`}
                    aria-hidden="true"
                  >
                    {item.kind === "automatic"
                      ? "A"
                      : item.kind === "safety"
                        ? "S"
                        : "B"}
                  </div>
                  <div className="backup-copy">
                    <h3>{date(item.createdAt)}</h3>
                    <p>
                      {item.portraitCount} portraits · {item.feedbackCount}{" "}
                      notes · {item.imageCount} photos ·{" "}
                      {item.linkedFolderCount} folder links · {size(item.size)}
                    </p>
                    <small>
                      {item.kind === "safety"
                        ? "Recovery safety copy"
                        : `${item.kind[0].toUpperCase()}${item.kind.slice(1)} backup`}{" "}
                      ·{" "}
                      {item.integrity === "verified"
                        ? "Verified"
                        : "Ready to verify"}
                    </small>
                  </div>
                  <div className="backup-row-actions">
                    <button
                      disabled={!!busy}
                      onClick={() =>
                        void run("Checking backup…", () => inspect(item.path))
                      }
                    >
                      Preview / Restore
                    </button>
                    <button
                      disabled={!!busy}
                      onClick={() =>
                        void run("Exporting backup…", async () => {
                          if (await backups.export(item))
                            onNotice("Backup exported.");
                        })
                      }
                    >
                      Export…
                    </button>
                    <button
                      disabled={!!busy}
                      aria-label={`Delete backup from ${date(item.createdAt)}`}
                      onClick={() => setDeleting(item)}
                    >
                      Delete
                    </button>
                  </div>
                </article>
              ))
            ) : (
              <div className="backup-empty">
                <h3>No backups yet</h3>
                <p>
                  Create one now, then export a copy to another drive if you
                  wish.
                </p>
              </div>
            )}
          </section>
          <section className="backup-scope">
            <h2>What a backup contains</h2>
            <div>
              <p>
                <strong>Included</strong>
                <br />
                Names, notes, portrait order, collections and themes,
                app-managed photos and crops, Boards, appearance, and exact
                linked-folder paths. Feedback notes, including their categories
                and archive, are included.
              </p>
              <p>
                <strong>Folder links</strong>
                <br />
                ORGANISATION stores the path. It never copies, scans, moves, or
                changes files inside linked folders.
              </p>
              <p>
                <strong>Before restore</strong>
                <br />
                The current catalogue is saved automatically as a safety backup.
                Replace and Merge both validate the archive first.
              </p>
            </div>
          </section>
        </main>
      </div>
      {selected && single && (
        <PortraitRestore
          path={selected.path}
          beforeTransfer={beforeTransfer}
          onClose={() => setSingle(false)}
          onDone={async () => {
            setSingle(false);
            setSelected(null);
            onNotice(
              "Selected portrait details restored. A safety backup was saved.",
              "success",
            );
            try {
              await onRestored();
              await refresh();
            } catch (e) {
              onNotice(userMessage(e), "error");
            }
          }}
        />
      )}
      {selected && !single && (
        <Modal
          title="Restore preview"
          onClose={() => !busy && setSelected(null)}
        >
          <div className="restore-preview">
            <p className="restore-verified">✓ Integrity verified</p>
            <dl>
              <div>
                <dt>Created</dt>
                <dd>{date(selected.createdAt)}</dd>
              </div>
              <div>
                <dt>Portraits</dt>
                <dd>{selected.portraitCount}</dd>
              </div>
              <div>
                <dt>App-managed photos</dt>
                <dd>{selected.imageCount}</dd>
              </div>
              <div>
                <dt>Folder links</dt>
                <dd>{selected.linkedFolderCount}</dd>
              </div>
              <div>
                <dt>Collections / Boards</dt>
                <dd>
                  {selected.tagCount} / {selected.boardCount}
                </dd>
              </div>
              <div>
                <dt>Size</dt>
                <dd>{size(selected.size)}</dd>
              </div>
              <div>
                <dt>Feedback notes</dt>
                <dd>{selected.feedbackCount}</dd>
              </div>
            </dl>
            {selected.missingManagedFiles > 0 && (
              <p className="error">
                This backup records {selected.missingManagedFiles} unavailable
                app-managed photo file(s). Those cards will retain their records
                and show a missing image.
              </p>
            )}
            <button
              disabled={!!busy || !selected.portraitCount}
              onClick={() =>
                void run("Preparing portrait comparison…", async () => {
                  await beforeTransfer?.();
                  if (mounted.current) setSingle(true);
                })
              }
            >
              Restore one portrait…
            </button>
            <fieldset disabled={!!busy}>
              <legend>Restore method</legend>
              {!laptop && (
                <label>
                  <input
                    type="radio"
                    checked={mode === "replace"}
                    onChange={() => {
                      setMode("replace");
                      setConfirmed(false);
                    }}
                  />{" "}
                  Replace this catalogue{" "}
                  <small>
                    Restore everything exactly as it was in the backup.
                  </small>
                </label>
              )}
              {!laptop && (
                <label>
                  <input
                    type="radio"
                    checked={mode === "merge"}
                    onChange={() => {
                      setMode("merge");
                      setConfirmed(false);
                    }}
                  />{" "}
                  Merge missing items{" "}
                  <small>
                    Add portraits, Boards and Feedback notes whose IDs are not
                    already here. Current settings stay in place. Portraits keep
                    matching categories; if a category was deleted, its imported
                    portraits go into the first remaining category.
                  </small>
                </label>
              )}
              <label>
                <input
                  type="radio"
                  checked={mode === "roster"}
                  onChange={() => {
                    setMode("roster");
                    setConfirmed(false);
                  }}
                />{" "}
                Import three-column arrangement{" "}
                <small>
                  Update matching portraits by stable ID and add new ones, in
                  their exported category/order. Copy names, covers/crops and
                  photos-per-row counts. Preserve existing desktop folder links,
                  notes, collections, albums and ratings. Unmentioned portraits
                  remain at the end of their categories. No records are deleted;
                  this is a one-way import, not automatic conflict merging.
                </small>
              </label>
            </fieldset>
            <label className="restore-confirm">
              <input
                type="checkbox"
                disabled={!!busy}
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
              />{" "}
              I understand that a safety backup of the current catalogue will be
              created first.
            </label>
            <div className="dialog-footer">
              <button disabled={!!busy} onClick={() => setSelected(null)}>
                Cancel
              </button>
              <button
                className="primary"
                disabled={!confirmed || !!busy}
                onClick={() =>
                  void run("Validating and restoring…", async () => {
                    await beforeTransfer?.();
                    const value = await backups.restore(selected.path, mode);
                    setResult(value);
                    setSelected(null);
                    try {
                      await onRestored();
                      await refresh();
                    } catch (error) {
                      throw new Error(
                        `Restore completed, but the view could not refresh. Reopen the catalogue. ${userMessage(error)}`,
                        { cause: error },
                      );
                    }
                  })
                }
              >
                {mode === "roster"
                  ? "Import arrangement"
                  : `Restore ${mode === "replace" ? "backup" : "missing items"}`}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {deleting && (
        <ProtectedDeleteModal
          title="Delete this backup?"
          onClose={() => setDeleting(null)}
        >
          <p>
            The catalogue and photos inside this saved backup will be removed
            from ORGANISATION’s backup list.
          </p>
          <div className="dialog-footer">
            <button data-autofocus onClick={() => setDeleting(null)}>
              Cancel
            </button>
            <button
              className="error"
              disabled={!!busy}
              onClick={() => {
                const item = deleting;
                void run("Deleting backup…", async () => {
                  setDeleting(null);
                  await backups.remove(item.id);
                  await refresh();
                });
              }}
            >
              Delete backup
            </button>
          </div>
        </ProtectedDeleteModal>
      )}
      {result && (
        <Modal title="Restore complete" onClose={() => setResult(null)}>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <p>
            {result.mode === "roster"
              ? `Imported ${result.portraitsAdded} new portraits and updated ${result.portraitsUpdated ?? 0} matching portraits. Their names, photos and category order are ready.`
              : result.mode === "replace"
                ? `Restored ${result.portraitsAdded} portraits.`
                : `Added ${result.portraitsAdded} portraits and ${result.boardsAdded} Boards; skipped ${result.portraitsSkipped} portraits already present.`}
          </p>
          <p>
            A safety backup of the previous catalogue was created automatically.
          </p>
          {result.mode !== "roster" && (
            <p>
              {result.feedbackAdded} Feedback notes{" "}
              {result.mode === "replace" ? "restored" : "added"}.
            </p>
          )}
          <div className="dialog-footer">
            <button className="primary" onClick={() => setResult(null)}>
              Done
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
