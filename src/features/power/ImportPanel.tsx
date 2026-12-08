import { userMessage } from "../../services/errors";
import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import type { Section } from "../../types/domain";
import { usePowerContext } from "./PowerContext";
import { powerApi } from "./service";
import { PHOTO_FORMATS } from "../../services/photoFormats";
export function ImportPanel({ sections }: { sections: Section[] }) {
  const power = usePowerContext()!,
    [batchId, setBatchId] = useState(""),
    [section, setSection] = useState(sections[0]?.id ?? ""),
    [running, setRunning] = useState(false),
    [message, setMessage] = useState(""),
    [page, setPage] = useState(0);
  const stop = useRef(false),
    mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stop.current = true;
    };
  }, []);
  const batch = power.data.intake_batches.find((b) => b.id === batchId),
    entries = power.data.intake_entries.filter((e) => e.batch_id === batchId),
    last = Math.max(0, Math.ceil(entries.length / 30) - 1),
    current = Math.min(page, last);
  const task = async (action: () => Promise<unknown>) => {
    try {
      await power.task(action);
      setMessage("");
    } catch (e) {
      setMessage(userMessage(e));
    }
  };
  async function scan() {
    const path = await open({
      directory: true,
      multiple: false,
      title: "Choose an image intake folder",
    });
    if (typeof path !== "string") return;
    await task(async () =>
      setBatchId(await powerApi.scan(path, section, null)),
    );
  }
  async function run() {
    stop.current = false;
    setRunning(true);
    let imported = 0,
      failed = 0;
    for (const entry of entries.filter((e) => e.status === "pending")) {
      if (stop.current) break;
      try {
        const outcome = await power.task(() => powerApi.intake(entry.id));
        if (outcome === "Imported.") imported++;
      } catch {
        failed++;
      }
      if (mounted.current)
        setMessage(`${imported} imported · ${failed} need attention`);
    }
    if (mounted.current) {
      setRunning(false);
      setMessage(
        `${imported} imported · ${failed} need attention${stop.current ? " · paused" : ""}`,
      );
    }
  }
  return (
    <section className="power-panel">
      <h2>Photo import inbox</h2>
      <p>
        Scan a chosen folder for {PHOTO_FORMATS} files, then approve individual
        photos or the pending batch. Only this folder is scanned; subfolders and
        linked folders are not scanned automatically. Completed entries survive
        restart.
      </p>
      <div className="power-row">
        <label>
          New intake destination
          <select
            aria-label="Intake destination"
            value={section}
            onChange={(e) => setSection(e.target.value)}
          >
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <button
          disabled={power.busy || running}
          onClick={() => {
            void scan().catch((e) => setMessage(userMessage(e)));
          }}
        >
          Choose intake folder
        </button>
        <select
          aria-label="Saved intake"
          value={batchId}
          onChange={(e) => {
            setBatchId(e.target.value);
            setPage(0);
          }}
          disabled={running}
        >
          <option value="">Choose a saved intake…</option>
          {power.data.intake_batches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.root} · {b.created_at}
            </option>
          ))}
        </select>
      </div>
      {batch && (
        <>
          <p>
            {batch.root} →{" "}
            {sections.find((s) => s.id === batch.section_id)?.name}
          </p>
          <div className="power-row">
            <button
              disabled={power.busy || running}
              onClick={() =>
                void task(() =>
                  powerApi.scan(batch.root, batch.section_id, batch.id),
                )
              }
            >
              Scan for new / changed files
            </button>
            <button
              disabled={
                power.busy ||
                running ||
                !entries.some((e) => e.status === "pending")
              }
              onClick={() => void run()}
            >
              Import {entries.filter((e) => e.status === "pending").length}{" "}
              pending photos
            </button>
            {running && (
              <button
                onClick={() => {
                  stop.current = true;
                }}
              >
                Pause after current photo
              </button>
            )}
            <span>
              {entries.filter((e) => e.status === "imported").length} imported ·{" "}
              {entries.filter((e) => e.status === "error").length} need
              attention
            </span>
          </div>
          <div className="power-list">
            {entries.slice(current * 30, current * 30 + 30).map((entry) => (
              <article key={entry.id}>
                <strong>{entry.path.split(/[\\/]/).pop()}</strong>
                <p>
                  {entry.status}
                  {entry.error && ` · ${entry.error}`}
                </p>
                {["pending", "error"].includes(entry.status) && (
                  <div className="power-row">
                    <button
                      disabled={power.busy || running}
                      onClick={() => void task(() => powerApi.intake(entry.id))}
                    >
                      Import / retry
                    </button>
                    {entry.error.includes("Exact photo") && (
                      <button
                        disabled={power.busy || running}
                        onClick={() =>
                          void task(() =>
                            powerApi.intake(entry.id, false, true),
                          )
                        }
                      >
                        Import duplicate explicitly
                      </button>
                    )}
                    <button
                      disabled={power.busy || running}
                      onClick={() =>
                        void task(() => powerApi.intake(entry.id, true))
                      }
                    >
                      Skip
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
          <div className="power-row">
            <button disabled={!current} onClick={() => setPage(current - 1)}>
              Previous page
            </button>
            <span>
              {current + 1}/{last + 1}
            </span>
            <button
              disabled={current >= last}
              onClick={() => setPage(current + 1)}
            >
              Next page
            </button>
          </div>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
