import { PageHeader } from "./PageHeader";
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
      <div className="masthead v2-masthead">
        <PageHeader
          title="Portrait catalogue."
          description="Your portable visual archive."
          actions={
            <>
              <button className="v2-secondary" onClick={p.onBackups}>
                Transfer workspace…
              </button>
              <button className="v2-primary" onClick={p.onAdd}>
                Add portrait
              </button>
            </>
          }
        />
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
      </div>
    );
  return (
    <div className="masthead v2-masthead catalogue-toolbar">
      <header className="catalogue-header">
        <div className="catalogue-title">
          <h1>Portrait catalogue.</h1>
          <span>
            {p.query || p.workspace?.filtered
              ? `${p.matchCount} matches`
              : `${p.portraitCount} portraits`}
          </span>
        </div>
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
              <Icon name="close" size={16} />
            </button>
          )}
        </label>
        <div className="catalogue-primary-actions">
          <button className="v2-secondary" onClick={p.onImportImages}>
            <Icon name="folder" size={16} />
            Import images
          </button>
          <button className="v2-primary" onClick={p.onAdd}>
            <Icon name="plus" size={16} />
            Add portrait
          </button>
        </div>
      </header>
      <div className="catalogue-controls">
        <nav className="section-segments" aria-label="Section focus">
          <button
            aria-label="ALL"
            aria-pressed={!p.focus}
            onClick={() => p.onFocus(null)}
          >
            All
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
        <div
          className="catalogue-view-controls"
          role="group"
          aria-label="View controls"
        >
          <button
            title="Review portraits"
            aria-label="Review portraits"
            disabled={p.reviewDisabled}
            onClick={p.onReview}
          >
            <Icon name="review" size={18} />
          </button>
          <button
            title="Navigator"
            aria-label="Navigator"
            aria-pressed={p.navigatorVisible}
            onClick={p.onNavigator}
          >
            <Icon name="navigator" size={18} />
          </button>
          <button
            title="Zoom tool · drag right to zoom in; left to zoom out"
            aria-label="Zoom tool"
            aria-pressed={p.zoomTool}
            onClick={p.onZoomTool}
          >
            <Icon name="zoom" size={18} />
          </button>
          <button
            title="Reset view"
            aria-label="Reset view"
            onClick={p.onResetView}
          >
            <Icon name="fullscreen" size={18} />
          </button>
          <button
            title="Enter Zen Mode"
            aria-label="Enter Zen Mode"
            onClick={p.onZen}
          >
            <Icon name="zen" size={18} />
          </button>
        </div>
        {p.workspace && (
          <div className="catalogue-history" role="group" aria-label="History">
            <button
              title="Undo (Ctrl+Z)"
              onClick={p.workspace.onUndo}
              disabled={
                p.workspace.busy || !p.workspace.history.some((h) => h.applied)
              }
            >
              <Icon name="undo" size={16} />
              Undo
            </button>
            <button
              title="Redo (Ctrl+Y)"
              onClick={p.workspace.onRedo}
              disabled={
                p.workspace.busy || !p.workspace.history.some((h) => !h.applied)
              }
            >
              <Icon name="redo" size={16} />
              Redo
            </button>
          </div>
        )}
        <div className="catalogue-mode" role="group" aria-label="Mode">
          <span>Mode</span>
          <button
            aria-label="Photo Installation Mode"
            title="Photo Installation Mode"
            aria-pressed={p.installation.enabled}
            onClick={p.installation.toggle}
          >
            Photo
          </button>
          <button
            aria-label="Name Editing Mode"
            title="Name Editing Mode"
            aria-pressed={p.naming.enabled}
            onClick={p.naming.toggle}
          >
            Names
          </button>
          <button
            aria-label="Folder Linking Mode"
            title="Folder Linking Mode"
            aria-pressed={p.linking.enabled}
            onClick={p.linking.toggle}
          >
            Folders
          </button>
        </div>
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
          <summary>Tools</summary>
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
            {p.workspace && (
              <div className="v2-tool-grid">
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
            )}
            <div className="v2-tool-grid">
              <button
                aria-label="Momentum Pan"
                aria-expanded={p.momentumOpen}
                onClick={p.onMomentum}
              >
                Momentum Pan
              </button>
              <button onClick={p.onSettings}>Catalogue settings</button>
            </div>
            <div className="catalogue-danger">
              <button
                className="v2-danger"
                onClick={p.onDeleteAll}
                disabled={p.deleteAllDisabled}
              >
                Delete all in{" "}
                {p.sections.find((s) => s.id === p.focus)?.name ?? "section"}
              </button>
            </div>
          </div>
        </details>
      </div>
    </div>
  );
}
