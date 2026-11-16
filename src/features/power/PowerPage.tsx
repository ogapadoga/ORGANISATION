import { PageHeader } from "../../components/PageHeader";
import { useState } from "react";
import type { Portrait, Section } from "../../types/domain";
import type { Tag } from "../tags/types";
import type { WorkspaceSnapshot } from "../workspace/types";
import { usePowerContext } from "./PowerContext";
import { ProjectsPanel } from "./ProjectsPanel";
import { RoomsPanel } from "./RoomsPanel";
import { ImportPanel } from "./ImportPanel";
import { SpreadsheetPanel } from "./SpreadsheetPanel";
import { ColourPanel } from "./ColourPanel";
import { StoragePanel } from "./StoragePanel";
import "./power.css";
export type PowerTab =
  "projects" | "smart" | "inbox" | "spreadsheet" | "colour" | "storage";
const tabs: { id: PowerTab; name: string }[] = [
  { id: "projects", name: "Projects" },
  { id: "smart", name: "Smart Rooms" },
  { id: "inbox", name: "Import inbox" },
  { id: "spreadsheet", name: "Spreadsheet" },
  { id: "colour", name: "Colour search" },
  { id: "storage", name: "Storage health" },
];
export function PowerPage({
  initialTab = "projects",
  roomId,
  sections,
  tags,
  workspace,
  onProfile,
  onReview,
}: {
  initialTab?: PowerTab;
  roomId?: string;
  sections: Section[];
  tags: Tag[];
  workspace: WorkspaceSnapshot;
  onBack: () => void;
  onProfile: (id: string) => void;
  onReview: (people: Portrait[], projectId?: string) => void;
}) {
  const power = usePowerContext()!,
    [tab, setTab] = useState<PowerTab>(initialTab);
  return (
    <div className="power-page">
      <PageHeader
        title="Studio tools"
        tabs={
          <nav
            className="collection-tabs"
            aria-label="Studio tool sections"
            role="tablist"
          >
            {tabs.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                disabled={power.busy}
                onClick={() => setTab(t.id)}
              >
                {t.name}
              </button>
            ))}
          </nav>
        }
      />
      {power.error && <p role="alert">{power.error}</p>}
      {tab === "projects" && (
        <ProjectsPanel
          initialId={roomId}
          onProfile={onProfile}
          onReview={onReview}
        />
      )}
      {tab === "smart" && (
        <RoomsPanel
          initialId={roomId}
          tags={tags}
          onProfile={onProfile}
          onReview={onReview}
        />
      )}
      {tab === "inbox" && <ImportPanel sections={sections} />}
      {tab === "spreadsheet" && (
        <SpreadsheetPanel
          sections={sections}
          tags={tags}
          workspace={workspace}
        />
      )}
      {tab === "colour" && (
        <ColourPanel tags={tags} onProfile={onProfile} onReview={onReview} />
      )}
      {tab === "storage" && <StoragePanel />}
    </div>
  );
}
