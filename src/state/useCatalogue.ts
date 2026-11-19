import { useNotifications, setNotice, reportError } from "./notifications";
import { userMessage } from "../services/errors";
import type { FolderStatus, Section } from "../types/domain";
import { useCallback, useEffect, useRef, useState } from "react";
import { catalogue, type Snapshot } from "../services/catalogue";
import { SettingsWriter } from "./settingsWriter";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { flushKeepNotes } from "../features/keep-notes/draft";
import {
  flushWorkspaceTasks,
  runWorkspaceTask,
} from "../features/workspace/pending";
export function useCatalogue() {
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const notices = useNotifications();
  const notice = notices.at(-1)?.message ?? "";
  const writer = useRef<SettingsWriter | null>(null);
  const revision = useRef(0);
  const settingRevisions = useRef(new Map<string, number>());
  const sectionRevision = useRef(0);
  const latestLoad = useRef(0);
  if (!writer.current)
    writer.current = new SettingsWriter(catalogue.settings, reportError);
  const flushSettings = useCallback(() => writer.current!.flush(), []);
  useEffect(() => {
    if (!isTauri()) return;
    const appWindow = getCurrentWindow();
    const unlisten = appWindow.onCloseRequested(async (event) => {
      event.preventDefault();
      try {
        await flushWorkspaceTasks();
        await flushKeepNotes();
        await writer.current!.flush();
        await appWindow.destroy();
      } catch (e) {
        reportError(userMessage(e));
        return;
      }
    });
    void unlisten.catch((e) => reportError(userMessage(e)));
    return () => {
      void unlisten.then(
        (stop) => stop(),
        () => {
          /* Listener registration failure was already reported above. */
        },
      );
    };
  }, []);
  const reload = useCallback(async () => {
    const request = ++latestLoad.current;
    const startedAt = revision.current;
    try {
      await writer.current!.flush();
      const data = await catalogue.load();
      if (request !== latestLoad.current) return;
      if (request === latestLoad.current) {
        setData((current) => {
          if (!current) return data;
          const settings = { ...data.settings };
          for (const [key, changedAt] of settingRevisions.current) {
            if (changedAt > startedAt) settings[key] = current.settings[key];
          }
          return {
            ...data,
            settings,
            sections:
              sectionRevision.current > startedAt
                ? current.sections
                : data.sections,
          };
        });
        setError("");
      }
      return data;
    } catch (e) {
      if (request !== latestLoad.current) return;
      setError(userMessage(e));
      throw e;
    }
  }, []);
  useEffect(() => {
    // reload owns read-error ordering; callers may still report current failures.
    void reload().catch(() => {
      /* The load or writer path already reports the failure and preserves pending state. */
    });
  }, [reload]);
  const act = useCallback(
    async (action: () => Promise<unknown>) => {
      return runWorkspaceTask(async () => {
        try {
          await action();
        } catch (e) {
          reportError(userMessage(e));
          return false;
        }
        try {
          await reload();
        } catch (e) {
          reportError(
            `Operation completed, but the view could not refresh. ${userMessage(e)}`,
          );
        }
        return true;
      });
    },
    [reload],
  );
  const persist = useCallback(
    (
      values: Record<string, unknown>,
      sections: Section[] = [],
      debounce = false,
    ) => {
      const changedAt = ++revision.current;
      for (const key of Object.keys(values))
        settingRevisions.current.set(key, changedAt);
      if (sections.length) sectionRevision.current = changedAt;
      setData((d) =>
        d
          ? {
              ...d,
              sections: sections.length
                ? d.sections.map(
                    (s) => sections.find((draft) => draft.id === s.id) ?? s,
                  )
                : d.sections,
              settings: { ...d.settings, ...values },
            }
          : d,
      );
      writer.current!.update(values, sections, debounce);
    },
    [],
  );
  useEffect(() => {
    const flush = () => {
      // The writer reports failures and retains pending edits; pagehide cannot await.
      void writer.current!.flush().catch(() => {
        /* The load or writer path already reports the failure and preserves pending state. */
      });
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);
  const updateStatus = useCallback(
    (id: string, path: string, status: FolderStatus) =>
      setData((d) =>
        d
          ? {
              ...d,
              portraits: d.portraits.map((p) =>
                p.id === id && p.linkedFolderPath === path
                  ? { ...p, lastFolderStatus: status }
                  : p,
              ),
            }
          : d,
      ),
    [],
  );
  return {
    updateStatus,
    data,
    error,
    notice,
    setNotice,
    reload,
    act,
    persist,
    flushSettings,
  };
}
