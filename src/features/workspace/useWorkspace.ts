import { userMessage } from "../../services/errors";
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Snapshot } from "../../services/catalogue";
import type { Section } from "../../types/domain";
import type { PortraitCanvasController } from "../portrait-size/usePortraitCanvas";
import { tagViews } from "../tags/viewPreferences";
import {
  emptyWorkspace,
  defaultFilters,
  type Filters,
  type SavedView,
  type ToolsAction,
  type ToolTab,
  type ViewState,
} from "./types";
import { matchesPortrait, parseFilters, parseView } from "./filters";
import { workspaceApi } from "./service";
import { useSelection } from "./useSelection";
import { beginWorkspaceTask } from "./pending";
import { sortCatalogue, type CatalogueOrder } from "./catalogueSort";
import type { Review } from "../power/types";
interface Options {
  reviews: Review[];
  catalogue: Snapshot | null;
  canvas: PortraitCanvasController;
  page: string;
  tagId: string | null;
  query: string;
  onQuery: (q: string) => void;
  onTagId: (id: string | null) => void;
  navigate: (page: "portraits" | "tags" | "tools") => void;
  reload: () => Promise<unknown>;
  flush: () => Promise<void>;
  notice: (
    s: string,
    severity?: "info" | "success" | "warning" | "error",
  ) => void;
  persist: (v: Record<string, unknown>, s?: Section[], d?: boolean) => void;
}
export function useWorkspace(o: Options) {
  const data = o.catalogue?.workspace ?? emptyWorkspace;
  const [filters, setFilters] = useState<Filters>({ ...defaultFilters }),
    [busy, setBusy] = useState(false),
    [tab, setTab] = useState<ToolTab>("history"),
    [restoredTag, setRestoredTag] = useState<
      (ViewState & { token: number }) | null
    >(null);
  const pending = useRef(false),
    options = useRef(o);
  options.current = o;
  const query = useDeferredValue(o.query);
  const matches = useCallback(
    (p: import("../../types/domain").Portrait) =>
      matchesPortrait(p, query, filters, data),
    [query, filters, data],
  );
  const [sort, setSort] = useState<CatalogueOrder>("manual");
  const filtered = useMemo(
    () =>
      sortCatalogue(
        o.catalogue?.portraits.filter(matches) ?? [],
        o.page === "tags" ? "manual" : sort,
        o.reviews,
      ),
    [o.catalogue?.portraits, matches, o.page, sort, o.reviews],
  );
  const focus =
    o.catalogue?.settings.last_view_mode === "focus"
      ? String(o.catalogue.settings.last_focused_section_id)
      : null;
  const orderedPeople = filtered.filter((p) =>
    o.page === "tags" && o.tagId
      ? p.tagIds?.includes(o.tagId)
      : !focus || p.sectionId === focus,
  );
  const order = (
    o.page === "tags"
      ? orderedPeople
      : (o.catalogue?.sections.flatMap((s) =>
          orderedPeople.filter((p) => p.sectionId === s.id),
        ) ?? [])
  ).map((p) => p.id);
  const selection = useSelection(o.catalogue?.portraits ?? [], order);
  const run = useCallback(async (action: ToolsAction) => {
    if (pending.current) return false;
    const finished = beginWorkspaceTask();
    pending.current = true;
    setBusy(true);
    let saved = false;
    try {
      options.current.canvas.stopMotion();
      await options.current.flush();
      const message = await workspaceApi.run(action);
      saved = true;
      await options.current.reload();
      options.current.notice(message);
      return true;
    } catch (e) {
      options.current.notice(
        saved
          ? `Change saved, but the view could not refresh. Reopen the catalogue. ${userMessage(e)}`
          : userMessage(e),
        "error",
      );
      return saved;
    } finally {
      finished();
      pending.current = false;
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        !(e.ctrlKey || e.metaKey) ||
        e.altKey ||
        e.repeat ||
        !["portraits", "tags", "tools", "boards"].includes(
          options.current.page,
        ) ||
        (e.target instanceof Element &&
          e.target.closest('input,textarea,select,[contenteditable="true"]')) ||
        document.querySelector("dialog[open],.menu-backdrop")
      )
        return;
      const name = e.key.toLowerCase();
      if (name !== "z" && name !== "y") return;
      e.preventDefault();
      void run({ kind: name === "y" || e.shiftKey ? "redo" : "undo" });
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [run]);
  const lastView = useRef<ViewState>({
    page: "portraits",
    tagId: null,
    focus: null,
    query: "",
    size: 72,
    left: 0,
    top: 0,
    filters: { ...defaultFilters },
  });
  const capture = () => {
    const current = options.current;
    if (current.page === "portraits")
      lastView.current = {
        page: "portraits",
        cataloguePage: String(
          current.catalogue?.settings.active_catalogue_page ?? "main",
        ),
        framed: current.canvas.framed,
        tagId: null,
        focus,
        query: current.query,
        size: Number(current.catalogue?.settings.portrait_size) || 72,
        left: current.canvas.viewport.left,
        top: current.canvas.viewport.top,
        filters,
      };
    if (current.page === "tags" && current.tagId) {
      const scroller =
          document.querySelector<HTMLElement>(".tag-people-scroll"),
        search = document.querySelector<HTMLInputElement>(
          '[aria-label="Search tag people"]',
        ),
        size = document.querySelector<HTMLInputElement>(
          '[aria-label="Tag portrait size"]',
        );
      const selects = document.querySelectorAll<HTMLSelectElement>(
        ".tag-world-tools select",
      );
      lastView.current = {
        page: "tags",
        tagId: current.tagId,
        focus: null,
        query: search?.value ?? "",
        size: Number(size?.value) || 140,
        left: scroller?.scrollLeft ?? 0,
        top: scroller?.scrollTop ?? 0,
        filters,
        tagSort: selects[0]?.value ?? "name",
        tagSource: selects[1]?.value ?? "",
        tagSecondary: selects[2]?.value ?? "",
      };
    }
  };
  const openTools = (next: ToolTab) => {
    capture();
    if (o.page === "tags") o.onQuery(lastView.current.query);
    setTab(next);
    o.navigate("tools");
  };
  const getView = (): ViewState => ({
    ...lastView.current,
    filters,
    query: o.page === "tools" ? o.query : lastView.current.query,
  });
  const restoreMain = useRef<ViewState | null>(null);
  const apply = (saved: SavedView) => {
    const v = parseView(saved.value);
    if (saved.kind === "filter") {
      setFilters(v?.filters ?? parseFilters(saved.value));
      if (v) o.onQuery(v.query);
      if (lastView.current.page === "tags")
        setRestoredTag({
          ...lastView.current,
          query: v?.query ?? lastView.current.query,
          token: Date.now(),
        });
      o.navigate(lastView.current.page);
      return;
    }
    if (!v) {
      o.notice("This saved view is invalid. Save it again from the roster.");
      return;
    }
    if (
      v.page === "tags" &&
      !o.catalogue?.tags?.tags.some((t) => t.id === v.tagId)
    ) {
      o.notice("This view's collection no longer exists.");
      return;
    }
    setFilters(v.filters);
    o.onQuery(v.page === "portraits" ? v.query : "");
    if (v.page === "portraits") {
      o.canvas.setFramed(v.framed === true);
      const validFocus = o.catalogue?.sections.some((s) => s.id === v.focus)
        ? v.focus
        : null;
      o.persist({
        active_catalogue_page:
          o.catalogue?.pages?.find((p) => p.id === v.cataloguePage)?.id ??
          "main",
        portrait_size: v.size,
        last_view_mode: validFocus ? "focus" : "all",
        last_focused_section_id: validFocus,
      });
      restoreMain.current = v;
      o.navigate("portraits");
    } else if (v.tagId) {
      o.onTagId(v.tagId);
      o.persist({
        tag_view_preferences: {
          ...tagViews(o.catalogue?.settings.tag_view_preferences),
          [v.tagId]: { size: Math.min(240, v.size), sort: v.tagSort ?? "name" },
        },
      });
      setRestoredTag({ ...v, token: Date.now() });
      o.navigate("tags");
    }
  };
  useEffect(() => {
    if (
      o.page !== "portraits" ||
      !restoreMain.current ||
      Number(o.catalogue?.settings.portrait_size) !== restoreMain.current.size
    )
      return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        const v = restoreMain.current,
          gallery = options.current.canvas.galleryRef.current;
        if (!v || !gallery) return;
        gallery.scrollLeft =
          Number(gallery.dataset.panOriginX) +
          v.left * Number(gallery.dataset.zoomScale);
        gallery.scrollTop =
          Number(gallery.dataset.panOriginY) +
          v.top * Number(gallery.dataset.zoomScale);
        options.current.canvas.onScroll();
        restoreMain.current = null;
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [o.page, o.catalogue?.settings.portrait_size, o.canvas.viewport.width]);
  return {
    data,
    filters,
    setFilters,
    busy,
    run,
    filtered,
    sort,
    setSort,
    matches,
    selection,
    tab,
    setTab,
    openTools,
    getView,
    apply,
    restoredTag,
  };
}
