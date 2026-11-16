import type { Severity } from "./notifications";
import { userMessage } from "../services/errors";
import { useCallback, useEffect, useRef } from "react";
import type { Portrait } from "../types/domain";
import { folders } from "../services/folders";
import { runWorkspaceTask } from "../features/workspace/pending";
export function useFolderActions<T extends Portrait = Portrait>(
  reload: () => Promise<{ portraits: T[] } | T[] | void>,
  notify: (text: string, severity?: Severity) => void,
  edit: (p: T) => void,
  folderService: typeof folders = folders,
) {
  const picking = useRef(false);
  const opening = useRef(0);
  useEffect(
    () => () => {
      opening.current++;
    },
    [],
  );
  const relink = useCallback(
    async (p: Portrait) => {
      if (picking.current) {
        notify("Wait for the current folder link to finish.");
        return;
      }
      picking.current = true;
      try {
        const path = await folderService.pick();
        if (!path) return;
        await runWorkspaceTask(async () => {
          // Native compare-and-set changes only this link, preserving edits made
          // while the folder picker was open and rejecting a changed link.
          await folderService.link(p.id, p.linkedFolderPath, path);
          const errors: string[] = [];
          try {
            await folderService.refresh(p.id);
          } catch (e) {
            errors.push(userMessage(e));
          }
          try {
            await reload();
          } catch (e) {
            errors.push(userMessage(e));
          }
          if (errors.length)
            notify(
              `Folder linked, but the view could not fully refresh. ${errors.join(" ")}`,
              "error",
            );
        });
      } catch (e) {
        notify(userMessage(e), "error");
      } finally {
        picking.current = false;
      }
    },
    [reload, notify, folderService],
  );
  const open = useCallback(
    async (p: Portrait) => {
      const request = ++opening.current;
      if (!p.linkedFolderPath) {
        await relink(p);
        return;
      }
      try {
        await folderService.open(p.id);
      } catch (e) {
        if (request !== opening.current) return;
        notify(userMessage(e), "error");
        try {
          const data = await reload();
          if (request !== opening.current) return;
          if (!data) {
            notify(
              "The view changed while opening this folder. Try again from the current item.",
            );
            return;
          }
          const current = (Array.isArray(data) ? data : data.portraits).find(
            (item) => item.id === p.id,
          );
          if (current) edit(current);
          else
            notify("This item no longer exists. The view has been refreshed.");
        } catch (readError) {
          if (request === opening.current)
            notify(
              `Could not refresh this item. ${userMessage(readError)}`,
              "error",
            );
        }
        return;
      }
      try {
        await reload();
      } catch (e) {
        if (request === opening.current)
          notify(
            `Folder opened, but the view could not refresh. ${userMessage(e)}`,
            "error",
          );
      }
    },
    [relink, reload, notify, edit, folderService],
  );
  const refresh = useCallback(
    async (p: Portrait) => {
      try {
        await folderService.refresh(p.id);
        await reload();
      } catch (e) {
        notify(userMessage(e), "error");
      }
    },
    [reload, notify, folderService],
  );
  const copy = useCallback(
    async (p: Portrait) => {
      if (!p.linkedFolderPath) return;
      try {
        await folderService.copy(p.linkedFolderPath);
        notify("Folder path copied.");
      } catch (e) {
        notify(userMessage(e), "error");
      }
    },
    [notify, folderService],
  );
  return { open, relink, refresh, copy };
}
