import type { SearchTarget } from "../features/power/workspaceSearch";
import type { Severity } from "../state/notifications";
import { userMessage } from "../services/errors";
import { useEffect, useRef, useState } from "react";
import { flushPageLeave } from "./pageLeave";
import { flushFeedback } from "../features/feedback/draft";

export type AppPage =
  | "portraits"
  | "boards"
  | "customise"
  | "tags"
  | "room"
  | "backups"
  | "feedback"
  | "tools"
  | "power"
  | "notes"
  | "director";

interface NavigationOptions {
  laptop: boolean;
  beforeNavigate: () => void;
  flushSettings: () => Promise<void>;
  notify: (message: string, severity?: Severity) => void;
}

/** Owns page history and the persistence barrier before leaving a workspace. */
export function useAppNavigation({
  laptop,
  beforeNavigate,
  flushSettings,
  notify,
}: NavigationOptions) {
  const [page, setPage] = useState<AppPage>("portraits");
  const [boardsVisited, setBoardsVisited] = useState(false);
  const [tagPageId, setTagPageId] = useState<string | null>(null);
  const [tagOrigin, setTagOrigin] = useState<"tags" | "room">("tags");

  const [searchTarget, setSearchTarget] = useState<
    (SearchTarget & { request: number }) | null
  >(null);
  const navigation = useRef(0);
  useEffect(
    () => () => {
      ++navigation.current;
    },
    [],
  );

  function navigate(next: AppPage, commit?: () => void) {
    if (laptop && next !== "portraits" && next !== "backups") return;
    const request = ++navigation.current;
    beforeNavigate();
    void flushPageLeave()
      .then(flushFeedback)
      .then(flushSettings)
      .then(() => {
        if (request !== navigation.current) return;
        setSearchTarget(null);
        commit?.();
        if (next === "boards") setBoardsVisited(true);
        setPage(next);
      })
      .catch((error: unknown) => {
        if (request === navigation.current) notify(userMessage(error), "error");
      });
  }

  function openTag(id: string) {
    const origin =
      page === "tags" ? tagOrigin : page === "room" ? "room" : "tags";
    navigate("tags", () => {
      setTagOrigin(origin);
      setTagPageId(id);
    });
  }

  function openTagsHub() {
    navigate("tags", () => {
      setTagPageId(null);
      setTagOrigin("tags");
    });
  }

  return {
    page,
    boardsVisited,
    searchTarget,
    openSearchRecord: (target: SearchTarget) =>
      navigate(target.page, () =>
        setSearchTarget({ ...target, request: navigation.current }),
      ),
    tagPageId,
    setTagPageId,
    tagOrigin,
    setTagOrigin,
    navigate,
    openTag,
    openTagsHub,
  };
}
