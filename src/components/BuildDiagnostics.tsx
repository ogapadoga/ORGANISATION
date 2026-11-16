import "./build-diagnostics.css";
import { useEffect, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
interface BuildIdentity {
  buildId: string;
  sourceFingerprint: string;
  profile: string;
  edition: string;
}
export function BuildDiagnostics() {
  const [identity, setIdentity] = useState<BuildIdentity | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const native = isTauri();
  useEffect(() => {
    if (!native) return;
    let active = true;
    void invoke<BuildIdentity>("build_identity").then(
      (value) => {
        if (active) setIdentity(value);
      },
      () => {
        if (active)
          setStatus(
            "Build identity is unavailable. You can retry after restarting the app.",
          );
      },
    );
    return () => {
      active = false;
    };
  }, [native]);
  if (
    !native ||
    !identity ||
    identity?.edition === "laptop" ||
    identity?.edition === "laptop-stress"
  )
    return null;
  async function exportReport() {
    setBusy(true);
    setStatus("");
    try {
      const path = await save({
        title: "Save diagnostics — choose a new filename",
        defaultPath: "organisation-diagnostics.json",
        filters: [{ name: "JSON diagnostics", extensions: ["json"] }],
      });
      if (path === null) {
        setStatus("Diagnostics save cancelled. No file was written.");
        return;
      }
      await invoke("save_diagnostics", { path });
      setStatus(
        "Diagnostics saved. You can review the JSON before sharing it.",
      );
    } catch {
      setStatus(
        "Diagnostics were not saved. Choose a new filename in a writable folder and retry. Existing files are never overwritten; an incomplete new file may remain after a write failure.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="build-diagnostics">
      <summary>Build and diagnostics</summary>
      {identity && (
        <>
          <p>
            Build <code>{identity.buildId}</code> ({identity.profile})
          </p>
          <p>
            Source fingerprint <code>{identity.sourceFingerprint}</code>
          </p>
        </>
      )}
      <p>
        Save a small technical report containing build identity, catalogue
        status and fixed event codes. It excludes pictures, names, text,
        collections, file and folder paths. Nothing is uploaded.
      </p>
      <button type="button" disabled={busy} onClick={() => void exportReport()}>
        {busy ? "Saving diagnostics…" : "Save diagnostics"}
      </button>
      {status && <p role="status">{status}</p>}
    </details>
  );
}
