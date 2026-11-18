import { userMessage } from "../../services/errors";
import { useEffect, useState } from "react";
import { usePowerContext } from "./PowerContext";
import { powerApi } from "./service";
import { backups, type BackupSummary } from "../backups/service";
import { open } from "@tauri-apps/plugin-dialog";
import { renderCropPng } from "../thumbnail/service";
import { freshTransform } from "../thumbnail/geometry";
import type { MissingImage, StorageReport } from "./types";
const size = (value: number) => `${(value / 1024 / 1024).toFixed(2)} MB`;
export function StoragePanel() {
  const power = usePowerContext()!,
    [report, setReport] = useState<StorageReport | null>(null),
    [archives, setArchives] = useState<BackupSummary[]>([]),
    [showMissing, setShowMissing] = useState(false),
    [limit, setLimit] = useState(30),
    [repairError, setRepairError] = useState(""),
    [ack, setAck] = useState(false),
    [message, setMessage] = useState("");
  async function inspect() {
    try {
      const result = await power.task(
        async () => ({
          storage: await powerApi.storage(),
          archives: await backups.list(),
        }),
        false,
      );
      setReport(result.storage);
      setArchives(result.archives);
      setAck(false);
    } catch (e) {
      setMessage(userMessage(e));
    }
  }
  async function repair(row: MissingImage) {
    setRepairError("");
    setMessage("");
    try {
      const saved = await power.task(async () => {
        if (row.rebuild && row.entry.source) {
          const transform = {
            ...freshTransform(),
            ...JSON.parse(row.entry.transform ?? "{}"),
          };
          await powerApi.repairImage(
            row,
            null,
            await renderCropPng(row.entry.source, transform),
          );
        } else {
          const path = await open({
            title: "Locate replacement image",
            multiple: false,
            filters: [
              { name: "Pictures", extensions: ["jpg", "jpeg", "png", "webp"] },
            ],
          });
          if (typeof path !== "string") return false;
          await powerApi.repairImage(row, path, null);
        }
        return true;
      });
      if (saved) {
        setMessage(`Repaired ${row.entry.portrait} · ${row.entry.label}.`);
        await inspect();
      }
    } catch (e) {
      setRepairError(userMessage(e));
    }
  }
  useEffect(() => {
    void inspect();
  }, []); // Inspection is deliberately user-refreshable, not a recurring disk scan.
  return (
    <section className="power-panel">
      <h2>Storage and backup health</h2>
      <p>
        Inspect only ORGANISATION's managed data. Linked folders and original
        import files are never cleanup targets. Recent unreferenced files are
        kept for at least 24 hours to protect active imports.
      </p>
      <div className="power-row">
        <button disabled={power.busy} onClick={() => void inspect()}>
          Refresh storage report
        </button>
        <button
          disabled={power.busy}
          onClick={() => {
            void power
              .task(() => backups.create(), false)
              .then(() => inspect())
              .catch((e) => setMessage(userMessage(e)));
          }}
        >
          Create verified backup
        </button>
      </div>
      {report && (
        <>
          <div className="power-stats">
            <p>
              <strong>{size(report.mediaBytes)}</strong>
              <br />
              {report.mediaCount} managed image files
            </p>
            <p>
              <strong>{size(report.backupBytes)}</strong>
              <br />
              Backup archives
            </p>
            <p>
              <strong>{size(report.databaseBytes)}</strong>
              <br />
              Catalogue database
            </p>
            <p>
              <button
                aria-expanded={showMissing}
                onClick={() => {
                  setShowMissing(!showMissing);
                  setLimit(30);
                }}
              >
                {report.missing} missing image references
              </button>
            </p>
          </div>
          {showMissing && (
            <section aria-label="Missing images">
              <h3>Missing images</h3>
              {report.missing === 0 && (
                <p>All referenced images are present.</p>
              )}
              {report.missing >
                new Set(report.affected.map((r) => r.path)).size && (
                <p>
                  Other missing files belong to workspace or recovery records. A
                  verified backup may contain them.
                </p>
              )}
              <div className="power-list">
                {report.affected.slice(0, limit).map((r) => (
                  <article key={r.entry.kind + r.entry.id + r.part}>
                    <strong>
                      {r.entry.portrait} ·{" "}
                      {r.entry.kind === "album" ? "Album · " : ""}
                      {r.entry.label}
                    </strong>
                    <p>
                      {r.part === "source" ? "Source image" : "Thumbnail"} ·{" "}
                      {r.path.split(/[\\/]/).at(-1)}
                    </p>
                    {r.blocked ? (
                      <p>
                        {r.part === "thumbnail" && r.entry.source
                          ? "Restore the source image first."
                          : "This reference is outside managed media storage."}
                      </p>
                    ) : (
                      <button
                        disabled={power.busy}
                        onClick={() => void repair(r)}
                      >
                        {r.rebuild
                          ? "Rebuild thumbnail"
                          : "Locate replacement…"}
                      </button>
                    )}
                  </article>
                ))}
              </div>
              {limit < report.affected.length && (
                <button onClick={() => setLimit((n) => n + 30)}>
                  Show more
                </button>
              )}
              {repairError && <p role="alert">{repairError}</p>}
            </section>
          )}
          <h3>Cleanup preview</h3>
          <p>
            {report.unused.length} unreferenced files eligible ·{" "}
            {size(report.unused.reduce((n, f) => n + f.bytes, 0))}
          </p>
          <details>
            <summary>Review filenames</summary>
            <div className="power-preview">
              {report.unused.map((f) => (
                <p key={f.name}>
                  {f.name} · {size(f.bytes)}
                </p>
              ))}
            </div>
          </details>
          <label>
            <input
              type="checkbox"
              checked={ack}
              onChange={(e) => setAck(e.target.checked)}
            />
            Remove only these {report.unused.length} unused app-managed image
            files
          </label>
          <button
            disabled={!ack || power.busy || !report.unused.length}
            onClick={() => {
              void power
                .task(
                  () => powerApi.storage(report.unused.map((f) => f.name)),
                  false,
                )
                .then((r) => {
                  setMessage(`${r.removed} unused files removed.`);
                  return inspect();
                })
                .catch((e) => setMessage(userMessage(e)));
            }}
          >
            Clean reviewed files
          </button>
        </>
      )}
      <h3>Backup integrity</h3>
      <p className="power-hint">
        Verify reads the complete archive and checks its recorded file hashes.
        It does not restore or change the catalogue.
      </p>
      <div className="power-list">
        {archives.map((archive) => (
          <article key={archive.id}>
            <strong>{archive.fileName}</strong>
            <p>
              {new Date(archive.createdAt * 1000).toLocaleString()} ·{" "}
              {size(archive.size)} · {archive.portraitCount} portraits ·{" "}
              {archive.imageCount} images
            </p>
            {archive.lastVerifiedAt && (
              <p>
                Last verified:{" "}
                {new Date(archive.lastVerifiedAt * 1000).toLocaleString()}
              </p>
            )}
            <button
              disabled={power.busy}
              onClick={() => {
                void power
                  .task(() => backups.verify(archive.id), false)
                  .then((r) =>
                    setMessage(
                      `${r.fileName}: ${r.integrity} · verified ${new Date().toLocaleString()}`,
                    ),
                  )
                  .catch((e) => setMessage(userMessage(e)));
              }}
            >
              Verify backup
            </button>
          </article>
        ))}
      </div>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
