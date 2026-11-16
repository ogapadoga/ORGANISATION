import { useEffect, useRef } from "react";
import type { Section } from "../types/domain";
import { Icon } from "./Icon";
import { EditingModeToggles } from "../features/name-editing/EditingModeToggles";
import type { NameEditingMode } from "../features/name-editing/useNameEditing";
import type { FolderLinkingMode } from "../features/folder-linking/useFolderLinking";
import type { PhotoInstallationMode } from "../features/photo-installation/usePhotoInstallation";
export interface ToolbarProps {
  onAdd: () => void;
  matchCount: number;
  onNotes?: () => void;
  onDirector?: () => void;
  laptop?: boolean;
  sidebar: {
    width: number;
    collapsed: boolean;
    onWidth: (width: number) => void;
    onToggle: () => void;
    onFlush: () => void;
    onBegin: () => void;
  };
  onStudio?: () => void;
  onCommands?: () => void;
  onReview: () => void;
  reviewDisabled: boolean;
  navigatorVisible: boolean;
  onNavigator: () => void;
  theme: import("../features/customise/uiTheme").UiTheme;
  onThemeChange: () => void;
  workspace?: {
    history: import("../features/workspace/types").HistoryEntry[];
    busy: boolean;
    selected: number;
    selecting: boolean;
    filtered: boolean;
    onTools: (tab: import("../features/workspace/types").ToolTab) => void;
    onUndo: () => void;
    onRedo: () => void;
    onSelect: () => void;
  };
  installation: PhotoInstallationMode;
  naming: NameEditingMode;
  linking: FolderLinkingMode;
  sections: Section[];
  focus: string | null;
  onFocus: (id: string | null) => void;
  onCategoryMenu: (section: Section) => void;
  query: string;
  onQuery: (value: string) => void;
  onSettings: () => void;
  onBoards: () => void;
  onCustomise: () => void;
  onTags: () => void;
  onRoom: () => void;
  onBackups: () => void;
  onFeedback: () => void;
  onImportImages: () => void;
  onDeleteAll: () => void;
  deleteAllDisabled: boolean;
  onZen: () => void;
  onResetView: () => void;
  zoomTool: boolean;
  onZoomTool: () => void;
  momentumOpen: boolean;
  onMomentum: () => void;
  boardsName: string;
  portraitCount: number;
}
export function Toolbar(p: ToolbarProps) {
  const tools = useRef<HTMLDetailsElement>(null);
  const closeTools = () => {
    if (tools.current) tools.current.open = false;
  };
  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !tools.current?.contains(event.target)
      )
        closeTools();
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  if (p.laptop)
    return (
      <header className="masthead v2-masthead">
        <div className="v2-heading">
          <span className="v2-eyebrow">YOUR PERSONAL ARCHIVE · LAPTOP</span>
          <h1>
            Portrait catalogue<span>.</span>
          </h1>
          <p>Your portable visual archive.</p>
        </div>
        <div className="v2-header-actions">
          <button className="v2-secondary" onClick={p.onBackups}>
            Transfer workspace…
          </button>
          <button className="v2-primary" onClick={p.onAdd}>
            Add portrait
          </button>
        </div>
        <div className="v2-catalogue-bar">
          <span>{p.portraitCount} portraits · 3 sections</span>
          <label className="search">
            <Icon name="search" />
            <input
              aria-label="Search portraits"
              placeholder="Search names & notes…"
              value={p.query}
              onChange={(e) => p.onQuery(e.target.value)}
            />
          </label>
        </div>
        <div className="v2-view-bar">
          <EditingModeToggles
            installation={p.installation}
            naming={p.naming}
            linking={p.linking}
          />
          <button onClick={p.onResetView}>Reset view</button>
        </div>
      </header>
    );
  return (
    <header className="masthead v2-masthead">
      <div className="v2-heading">
        <span className="v2-eyebrow">YOUR PERSONAL ARCHIVE</span>
        <h1>
          Portrait catalogue<span>.</span>
        </h1>
        <p>A place for every face. A little room to discover.</p>
      </div>
      <div className="v2-header-actions">
        <button className="v2-secondary" onClick={p.onImportImages}>
          <Icon name="folder" size={16} /> Import images
        </button>
        <button className="v2-primary" onClick={p.onAdd}>
          <Icon name="plus" size={17} /> Add portrait
        </button>
      </div>
      <div className="v2-catalogue-bar">
        <nav aria-label="Section focus">
          <button
            aria-label="ALL"
            aria-pressed={!p.focus}
            onClick={() => p.onFocus(null)}
          >
            All portraits
          </button>
          {p.sections.map((s) => (
            <button
              key={s.id}
              aria-pressed={p.focus === s.id}
              onClick={() => p.onFocus(s.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                p.onCategoryMenu(s);
              }}
              onKeyDown={(e) => {
                if (
                  e.key === "ContextMenu" ||
                  (e.shiftKey && e.key === "F10")
                ) {
                  e.preventDefault();
                  p.onCategoryMenu(s);
                }
              }}
            >
              <i style={{ background: s.color }} />
              {s.name}
            </button>
          ))}
        </nav>
        <label className="search">
          <Icon name="search" size={16} />
          <input
            aria-label="Search portraits"
            placeholder="Search names & notes…"
            value={p.query}
            onChange={(e) => p.onQuery(e.target.value)}
          />
          {p.query && (
            <button aria-label="Clear search" onClick={() => p.onQuery("")}>
              ×
            </button>
          )}
        </label>
      </div>
      <div className="v2-view-bar">
        <span className="v2-count">
          {p.query ? p.matchCount + " matches" : p.portraitCount + " portraits"}
          <span> / {p.sections.length} sections</span>
        </span>
        <div className="v2-view-actions">
          <button
            onClick={p.onReview}
            disabled={p.reviewDisabled}
            aria-label="Review portraits"
          >
            Review
          </button>
          <button
            aria-label="Navigator"
            aria-pressed={p.navigatorVisible}
            onClick={p.onNavigator}
          >
            Navigator
          </button>
          <button
            aria-label="Zoom tool"
            aria-pressed={p.zoomTool}
            title="Drag right to zoom in; left to zoom out"
            onClick={p.onZoomTool}
          >
            Zoom
          </button>
          <button onClick={p.onResetView}>Reset view</button>
          <button aria-label="Enter Zen Mode" onClick={p.onZen}>
            <Icon name="zen" size={15} />
          </button>
          <details
            ref={tools}
            className="v2-tool-menu"
            onKeyDown={(event) => {
              if (event.key === "Escape" && tools.current?.open) {
                event.preventDefault();
                event.stopPropagation();
                closeTools();
                tools.current.querySelector("summary")?.focus();
              }
            }}
          >
            <summary>Edit & tools</summary>
            <div
              className="v2-tool-popover"
              onClickCapture={(event) => {
                if (
                  (event.target as HTMLElement).closest("button:not(:disabled)")
                ) {
                  closeTools();
                  tools.current?.querySelector("summary")?.focus();
                }
              }}
            >
              <h3>Editing modes</h3>
              <EditingModeToggles
                installation={p.installation}
                naming={p.naming}
                linking={p.linking}
              />
              {p.workspace && (
                <>
                  <h3>Catalogue tools</h3>
                  <div className="v2-tool-grid">
                    <button
                      onClick={p.workspace.onUndo}
                      disabled={
                        p.workspace.busy ||
                        !p.workspace.history.some((h) => h.applied)
                      }
                    >
                      Undo
                    </button>
                    <button
                      onClick={p.workspace.onRedo}
                      disabled={
                        p.workspace.busy ||
                        !p.workspace.history.some((h) => !h.applied)
                      }
                    >
                      Redo
                    </button>
                    <button
                      aria-pressed={p.workspace.selecting}
                      onClick={p.workspace.onSelect}
                    >
                      Select portraits
                    </button>
                    <button onClick={() => p.workspace?.onTools("bulk")}>
                      Edit {p.workspace.selected} selected
                    </button>
                    <button onClick={() => p.workspace?.onTools("filters")}>
                      Filters{p.workspace.filtered ? " · on" : ""}
                    </button>
                    <button onClick={() => p.workspace?.onTools("views")}>
                      Saved views
                    </button>
                    <button onClick={() => p.workspace?.onTools("compare")}>
                      Compare
                    </button>
                    <button onClick={() => p.workspace?.onTools("history")}>
                      Catalogue tools
                    </button>
                  </div>
                </>
              )}
              <h3>View & category</h3>
              <div className="v2-tool-grid">
                <button
                  aria-label="Momentum Pan"
                  aria-expanded={p.momentumOpen}
                  onClick={p.onMomentum}
                >
                  Momentum Pan
                </button>
                <button onClick={p.onRoom}>Collection Room</button>
                <button onClick={p.onSettings}>Settings</button>
                <button
                  className="v2-danger"
                  onClick={p.onDeleteAll}
                  disabled={p.deleteAllDisabled}
                  title="Select a category to remove its portraits"
                >
                  Delete all
                </button>
              </div>
            </div>
          </details>
        </div>
      </div>
    </header>
  );
}
