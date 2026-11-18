import type { Severity } from "../../state/notifications";
import { userMessage } from "../../services/errors";
import { useEffect, useMemo, useRef } from "react";
import type { Snapshot } from "../../services/catalogue";
import { backups } from "./service";
import { useBackupCopyWorker } from "./secondCopy";
import { runWorkspaceTask } from "../workspace/pending";

const CHANGE_DEBOUNCE_MS = 1800;
const STARTUP_CHECK_MS = 200;
const CHANGE_CHECK_INTERVAL_MS = 30_000;
const SCHEDULE_CHECK_INTERVAL_MS = 60 * 60 * 1000;

/** Owns the schedule and in-flight guard for the workspace's automatic backups. */
export function useAutomaticBackup(
  snapshot: Snapshot | null,
  flushSettings: () => Promise<void>,
  notify: (message: string, severity?: Severity) => void,
) {
  useBackupCopyWorker(!!snapshot);
  const running = useRef(false);
  const fingerprint = useMemo(
    () =>
      snapshot
        ? JSON.stringify({
            portraits: snapshot.portraits.map((portrait) => [
              portrait.id,
              portrait.updatedAt,
            ]),
            sections: snapshot.sections.map((section) => [
              section.id,
              section.updatedAt,
            ]),
            tags: snapshot.tags,
            workspace: snapshot.workspace,
          })
        : "",
    [snapshot],
  );
  useEffect(() => {
    if (!snapshot) return;
    const schedule = String(snapshot.settings.backup_schedule ?? "off");
    if (schedule === "off") return;
    const retention = Math.max(
      1,
      Math.min(30, Number(snapshot.settings.backup_retention) || 7),
    );
    const check = () => {
      if (running.current) return;
      running.current = true;
      // The accepted check includes its prerequisite flush, so close cannot
      // overtake it before the native backup has even been dispatched.
      void runWorkspaceTask(async () => {
        await flushSettings();
        return backups.ensureAutomatic(schedule, retention);
      })
        .then((created) => created && notify("Automatic backup created."))
        .catch((error: unknown) => notify(userMessage(error), "error"))
        .finally(() => {
          running.current = false;
        });
    };
    const timer = setTimeout(
      check,
      schedule === "changes" ? CHANGE_DEBOUNCE_MS : STARTUP_CHECK_MS,
    );
    const interval = setInterval(
      check,
      schedule === "changes"
        ? CHANGE_CHECK_INTERVAL_MS
        : SCHEDULE_CHECK_INTERVAL_MS,
    );
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [fingerprint, snapshot, flushSettings, notify]);
}
