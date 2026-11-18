import { useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { userMessage } from "../../services/errors";
import {
  configureBackupCopy,
  syncBackupCopies,
  useBackupCopyStatus,
} from "./secondCopy";

const time = (seconds: number | null | undefined) =>
  seconds ? new Date(seconds * 1000).toLocaleString() : "None yet";
export function SecondCopyPanel({ disabled }: { disabled: boolean }) {
  const { status, busy, error } = useBackupCopyStatus();
  const [choosing, setChoosing] = useState(false),
    [pickerError, setPickerError] = useState("");
  const picking = useRef(false);
  const choose = async () => {
    if (picking.current) return;
    picking.current = true;
    setChoosing(true);
    setPickerError("");
    try {
      const folder = await open({
        directory: true,
        multiple: false,
        title: "Choose a folder on your backup drive",
      });
      if (typeof folder === "string") await configureBackupCopy(folder);
    } catch (e) {
      setPickerError(userMessage(e));
    } finally {
      picking.current = false;
      setChoosing(false);
    }
  };
  const locked = disabled || choosing || busy;
  return (
    <section className="backup-automatic" aria-label="Second backup copy">
      <div>
        <h2>Second backup copy</h2>
        {status?.destination ? (
          <>
            <p>{status.destination}</p>
            <p>
              Local archive last verified: {time(status.localVerifiedAt)}
              <br />
              Second copy last verified: {time(status.copyVerifiedAt)}
            </p>
            <p role="status">
              {status.pending} pending{" "}
              {status.pending === 1 ? "copy" : "copies"}
              {status.problem ? " · " + status.problem : ""}
            </p>
          </>
        ) : (
          <p>
            Choose a folder on a second drive to copy and verify each new
            backup. Pending copies retry when you reconnect the drive while the
            app is open.
          </p>
        )}
        {(error || pickerError) && (
          <p className="error" role="alert">
            {pickerError || error}
          </p>
        )}
      </div>
      <div className="backup-row-actions">
        <button disabled={locked} onClick={() => void choose()}>
          {status?.destination ? "Change copy folder…" : "Choose copy folder…"}
        </button>
        {status?.destination && (
          <>
            <button disabled={locked} onClick={() => void syncBackupCopies()}>
              Retry pending copies
            </button>
            <button
              disabled={locked}
              onClick={() => void configureBackupCopy(null)}
            >
              Turn off second copy
            </button>
          </>
        )}
      </div>
    </section>
  );
}
