import type { AppPage } from "../app/useAppNavigation";
import { Icon } from "./Icon";
import { SidebarResizeHandle } from "../features/sidebar/SidebarResizeHandle";
import type { ToolbarProps } from "./Toolbar";

export function ArchiveRail({
  laptop = false,
  page,
  count,
  collections,
  boardsName,
  sidebar,
  onNavigate,
  onTags,
  onStudio,
  onImageViewer,
  onNotes,
  onDirector,
  onSettings,
  onCommands,
  theme,
  onThemeChange,
}: {
  laptop?: boolean;
  page: AppPage;
  count: number;
  collections: number;
  boardsName: string;
  sidebar: ToolbarProps["sidebar"];
  onNavigate: (page: AppPage) => void;
  onTags: () => void;
  onStudio: () => void;
  onImageViewer: () => void;
  onNotes: () => void;
  onDirector: () => void;
  onSettings: () => void;
  onCommands: () => void;
  theme: "light" | "dark";
  onThemeChange: () => void;
}) {
  const link = (
    label: string,
    icon: "grid" | "folder" | "sliders",
    action: () => void,
    active = false,
    badge?: number,
  ) => (
    <button
      className="archive-nav-item"
      onClick={action}
      aria-current={active ? "page" : undefined}
      title={sidebar.collapsed ? label : undefined}
      aria-label={label}
    >
      <Icon name={icon} size={17} />
      <span>{label}</span>
      {badge !== undefined && <small>{badge}</small>}
    </button>
  );
  return (
    <aside
      className={`archive-rail${sidebar.collapsed ? " is-collapsed" : ""}`}
      aria-label="Main navigation"
    >
      <div className="archive-brand">
        <div className="archive-monogram" aria-hidden="true">
          O<span>·</span>
        </div>
        <div>
          <strong>ORGANISATION</strong>
          <span>A personal visual archive</span>
        </div>
        <b>V2</b>
      </div>
      <button
        className="archive-command"
        onClick={onCommands}
        aria-label="Quick search"
      >
        <Icon name="search" size={16} />
        <span>Find anything</span>
        <kbd>Ctrl K</kbd>
      </button>
      <nav aria-label="Workspace navigation">
        <p className="archive-nav-label">YOUR ARCHIVE</p>
        {link(
          "Catalogue",
          "grid",
          () => onNavigate("portraits"),
          page === "portraits",
          count,
        )}
        {link("Image Viewer", "grid", onImageViewer)}
        {!laptop && (
          <>
            {link(
              "Collections",
              "folder",
              onTags,
              page === "tags" || page === "room",
              collections,
            )}
            {link(
              boardsName,
              "folder",
              () => onNavigate("boards"),
              page === "boards",
            )}
            {link("Studio", "sliders", onStudio, page === "power")}
            <p className="archive-nav-label">WORKSPACE</p>
            {link("Director’s Desk", "grid", onDirector)}
            {link("Notes", "folder", onNotes)}
            {link(
              "Feedback",
              "sliders",
              () => onNavigate("feedback"),
              page === "feedback",
            )}
          </>
        )}
        <p className="archive-nav-label">LIBRARY CARE</p>
        {link(
          "Backups & recovery",
          "folder",
          () => onNavigate("backups"),
          page === "backups",
        )}
        {!laptop &&
          link(
            "Appearance",
            "sliders",
            () => onNavigate("customise"),
            page === "customise",
          )}
        {link("Settings", "sliders", onSettings)}
      </nav>
      <div className="archive-rail-bottom">
        <div className="archive-local">
          <i aria-hidden="true" />
          <div>
            <strong>Local library</strong>
            <span>Offline. Yours to keep.</span>
          </div>
        </div>
        <div className="archive-rail-actions">
          <button
            onClick={onThemeChange}
            role="switch"
            aria-checked={theme === "dark"}
            aria-label="Dark mode"
          >
            {theme === "dark" ? "Light appearance" : "Dark appearance"}
          </button>
          <button
            onClick={sidebar.onToggle}
            aria-label={
              sidebar.collapsed ? "Expand sidebar" : "Collapse sidebar"
            }
            aria-expanded={!sidebar.collapsed}
          >
            {sidebar.collapsed ? "›" : "‹"}
          </button>
        </div>
      </div>
      {!sidebar.collapsed && (
        <SidebarResizeHandle
          {...{
            width: sidebar.width,
            onWidth: sidebar.onWidth,
            onFlush: sidebar.onFlush,
            onBegin: sidebar.onBegin,
          }}
        />
      )}
    </aside>
  );
}
