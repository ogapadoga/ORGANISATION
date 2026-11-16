import { userMessage } from "../../services/errors";
import { useEffect, useState } from "react";
import { usePowerContext } from "./PowerContext";
import { powerApi } from "./service";
import { backups, type BackupSummary } from "../backups/service";
import type { StorageReport } from "./types";
const size = (value: number) => `${(value / 1024 / 1024).toFixed(2)} MB`;
export function StoragePanel() {
  const power = usePowerContext()!,
    [report, setReport] = useState<StorageReport | null>(null),
    [archives, setArchives] = useState<BackupSummary[]>([]),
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
              <strong>{report.missing}</strong>
              <br />
              Missing image references
            </p>
          </div>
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
