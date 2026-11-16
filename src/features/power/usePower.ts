import { userMessage } from "../../services/errors";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import type { Snapshot } from "../../services/catalogue";
import { beginWorkspaceTask } from "../workspace/pending";
import { emptyPower, type PowerAction, type PowerData } from "./types";
import { powerApi } from "./service";
export function usePower(
  snapshot: Snapshot | null,
  reload: () => Promise<unknown>,
) {
  const [data, setData] = useState<PowerData>(emptyPower),
    [busy, setBusy] = useState(false),
    [loadError, setLoadError] = useState(""),
    [error, setError] = useState("");
  const pending = useRef(false),
    revision = useRef(0);
  const linkedPortraitIds = useMemo(
    () => new Set(data.portrait_links.map((link) => link.portrait_id)),
    [data.portrait_links],
  );
  const refresh = useCallback(async () => {
    if (!isTauri()) return;
    const seq = ++revision.current;
    try {
      const next = await powerApi.load();
      if (seq === revision.current) {
        setData(next);
        setLoadError("");
      }
    } catch (e) {
      if (seq !== revision.current) return;
      setLoadError(userMessage(e));
      throw e;
    }
  }, []);
  useEffect(() => {
    void refresh().catch(() => {
      /* refresh exposes loadError in the Studio UI. */
    });
  }, [refresh, snapshot?.portraits, snapshot?.workspace?.history]);
  const task = useCallback(
    async <T>(action: () => Promise<T>, reloadCatalogue = true): Promise<T> => {
      if (pending.current) {
        const message = "Wait for the current catalogue operation to finish.";
        setError(message);
        throw new Error(message);
      }
      pending.current = true;
      setBusy(true);
      setError("");
      const done = beginWorkspaceTask();
      try {
        const result = await action();
        // The mutation has committed. A failed read must not invite another
        // create/import, and each dependent view still gets a refresh attempt.
        const reads = await Promise.allSettled([
          refresh(),
          ...(reloadCatalogue ? [reload()] : []),
        ]);
        const failures = reads.filter((read) => read.status === "rejected");
        if (failures.length)
          setError(
            `Operation completed, but the view could not fully refresh. ${failures.map((read) => userMessage(read.reason)).join(" ")}`,
          );
        return result;
      } catch (e) {
        setError(userMessage(e));
        throw e;
      } finally {
        pending.current = false;
        setBusy(false);
        done();
      }
    },
    [refresh, reload],
  );
  const run = useCallback(
    async (action: PowerAction) => {
      try {
        await task(async () => {
          try {
            return await powerApi.edit(action);
          } catch (e) {
            if (action.kind === "sheet") {
              // A rejected sheet transaction has no partial effects. Reload its
              // authoritative targets so Preview again can recover in place.
              try {
                await reload();
              } catch (readError) {
                throw new Error(
                  `${userMessage(e)} The catalogue could not refresh: ${userMessage(readError)}`,
                  { cause: readError },
                );
              }
            }
            throw e;
          }
        });
        return true;
      } catch {
        return false;
      }
    },
    [task, reload],
  );
  return {
    data,
    linkedPortraitIds,
    busy,
    error: error || loadError,
    refresh,
    run,
    task,
    people: snapshot?.portraits ?? [],
  };
}
